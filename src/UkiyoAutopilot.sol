// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {UkiyoSkillRouter} from "./UkiyoSkillRouter.sol";
import {UkiyoVault} from "./UkiyoVault.sol";

/// @title UkiyoAutopilot
/// @author Abhist Kamle
/// @notice Capital follows the scoreboard, without anyone having to watch it. A depositor opts in once, naming the
///         curators it is happy to be moved between. The moment one of its curators is locked out (its Edge index fell
///         past the drawdown limit, or losses used up its bond), anyone may move the depositor's shares out; at that
///         vault's next settlement the proceeds are re-deposited across the depositor's other curators by their skill
///         tests, with every new share going straight to the depositor.
///
/// @dev No pooled fund and no admin. The autopilot holds a depositor's shares only between `evacuate` and the vault's
///      settlement, and its tokens only inside `complete`. It acts only with the depositor's consent (a share
///      allowance and a plan) and only on a lock the vault itself reports, so a caller can trigger a move but cannot
///      choose where the money goes: the depositor's plan and the router's skill weights decide that.
///
///      Several depositors moved out of the same vault in the same epoch share one redemption there. The first
///      `complete` claims it; each depositor then takes its shares' part, and the last takes whatever rounding left,
///      so nothing stays behind.
// The autopilot's job is calling the plan's vaults, so it calls (and, for a bad plan, reverts) inside loops; every loop
// is bounded by the router's MAX_VAULTS, and every callee is an eligible vault or a pool token. Its state-changing
// entry points are nonReentrant, so the guard's own `_status` is what the reentrancy lint sees being written late.
// forge-lint: disable-start(calls-loop)
// forge-lint: disable-start(require-revert-in-loop)
// forge-lint: disable-start(reentrancy-no-eth)
contract UkiyoAutopilot is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice A depositor's shares on their way out of a locked vault.
    /// @param epoch The vault epoch the redemption was requested in.
    /// @param shares The depositor's shares in it.
    struct Exit {
        uint256 epoch;
        uint256 shares;
    }

    /// @notice One vault epoch's pooled redemption, once claimed.
    /// @param claimed Whether the autopilot has claimed it.
    /// @param amount0 token0 still to hand out.
    /// @param amount1 token1 still to hand out.
    /// @param shares Shares whose depositors have not completed yet.
    struct Pool {
        bool claimed;
        uint256 amount0;
        uint256 amount1;
        uint256 shares;
    }

    /// @notice The router whose skill weights and eligibility the autopilot follows.
    UkiyoSkillRouter public immutable router;

    /// @notice The pool's token0.
    IERC20 public immutable token0;

    /// @notice The pool's token1.
    IERC20 public immutable token1;

    /// @dev Each depositor's plan: the curators it is happy to be moved between.
    mapping(address user => UkiyoVault[]) internal _plans;

    /// @notice A depositor's pending exit from a vault.
    mapping(address user => mapping(address vault => Exit)) public exits;

    /// @notice A vault epoch's pooled redemption.
    mapping(address vault => mapping(uint256 epoch => Pool)) public pools;

    /// @notice `user` set its plan to `vaults`.
    event PlanSet(address indexed user, address[] vaults);

    /// @notice `user`'s `shares` left the locked vault `from`, redeeming in epoch `epoch`.
    event Evacuated(address indexed user, address indexed from, uint256 epoch, uint256 shares);

    /// @notice `user`'s proceeds from `from` (`amount0`, `amount1`) were re-deposited by skill; `returned0` and
    ///         `returned1` went back to it (no curator open, a refused slice, or rounding).
    event Moved(
        address indexed user,
        address indexed from,
        uint256 amount0,
        uint256 amount1,
        uint256 returned0,
        uint256 returned1
    );

    /// @notice The depositor has no plan.
    error NotEnrolled();

    /// @notice The vault's curator is in good standing: nothing to move away from.
    error NotLocked();

    /// @notice No shares to move (none held, or none approved), or no exit to complete.
    error NothingToMove();

    /// @notice An exit from this vault is already under way.
    error ExitPending();

    /// @notice The vault has not settled the exit's epoch yet.
    error NotSettled();

    /// @notice A vault the router does not route to, or a bad plan.
    error BadPlan();

    /// @param router_ The router whose skill weights and eligibility to follow.
    constructor(UkiyoSkillRouter router_) {
        router = router_;
        token0 = router_.token0();
        token1 = router_.token1();
    }

    /// @notice Opt in: the curators you are happy to be moved between. Then approve this contract for your shares in
    ///         any of them it may move you out of. An empty list opts out.
    /// @param vaults Eligible vaults, each listed once, at most the router's `MAX_VAULTS`.
    function setPlan(UkiyoVault[] calldata vaults) external {
        uint256 n = vaults.length;
        if (n > router.MAX_VAULTS()) revert BadPlan();
        address[] memory list = new address[](n);
        for (uint256 i; i < n; ++i) {
            address v = address(vaults[i]);
            if (!router.isEligible(v)) revert BadPlan();
            for (uint256 k; k < i; ++k) {
                if (list[k] == v) revert BadPlan();
            }
            list[i] = v;
        }
        _plans[msg.sender] = vaults;
        emit PlanSet(msg.sender, list);
    }

    /// @notice A depositor's plan.
    function plan(address user) external view returns (UkiyoVault[] memory) {
        return _plans[user];
    }

    /// @notice Move `user`'s shares out of `from` while its curator is locked out. Anyone may call it. The shares are
    ///         redeemed at `from`'s next settlement; `complete` then re-deposits the proceeds by skill.
    /// @param user An enrolled depositor that approved this contract for its `from` shares.
    /// @param from A vault whose curator is locked out (`onProbation`).
    function evacuate(address user, UkiyoVault from) external nonReentrant {
        if (_plans[user].length == 0) revert NotEnrolled();
        if (!router.isEligible(address(from))) revert BadPlan();
        if (!from.onProbation()) revert NotLocked();
        Exit storage x = exits[user][address(from)];
        if (x.shares != 0) revert ExitPending();
        uint256 shares = Math.min(from.balanceOf(user), from.allowance(user, address(this)));
        if (shares == 0) revert NothingToMove();
        uint256 e = from.epoch();
        x.epoch = e;
        x.shares = shares;
        pools[address(from)][e].shares += shares;
        // `user`'s consent is its share allowance and its plan, and the vault reported the lock: that is the design
        // forge-lint: disable-next-line(arbitrary-send-erc20)
        IERC20(address(from)).safeTransferFrom(user, address(this), shares);
        from.requestRedeem(shares);
        // the only callees are an eligible vault and its own share token
        // forge-lint: disable-next-line(reentrancy-events)
        emit Evacuated(user, address(from), e, shares);
    }

    /// @notice Once `from` has settled the exit's epoch, claim `user`'s proceeds and re-deposit them across its plan
    ///         by the curators' skill tests, as the router splits a deposit; new shares go to `user`. Anyone may call
    ///         it. What no open curator can take goes back to `user`.
    /// @param user A depositor with a pending exit from `from`.
    /// @param from The vault it was moved out of.
    function complete(address user, UkiyoVault from) external nonReentrant {
        Exit memory x = exits[user][address(from)];
        if (x.shares == 0) revert NothingToMove();
        if (from.epoch() <= x.epoch) revert NotSettled();
        delete exits[user][address(from)];

        Pool storage p = pools[address(from)][x.epoch];
        if (!p.claimed) {
            uint256 b0 = token0.balanceOf(address(this));
            uint256 b1 = token1.balanceOf(address(this));
            from.claimRedemption(x.epoch);
            p.claimed = true;
            p.amount0 = token0.balanceOf(address(this)) - b0;
            p.amount1 = token1.balanceOf(address(this)) - b1;
        }
        // this depositor's part of the pooled redemption; the last one out takes what rounding left
        uint256 out0 = Math.mulDiv(p.amount0, x.shares, p.shares);
        uint256 out1 = Math.mulDiv(p.amount1, x.shares, p.shares);
        p.amount0 -= out0;
        p.amount1 -= out1;
        p.shares -= x.shares;

        (uint256 back0, uint256 back1) = _redeposit(user, out0, out1);
        if (back0 != 0) token0.safeTransfer(user, back0);
        if (back1 != 0) token1.safeTransfer(user, back1);
        // the only callees are eligible vaults, the router's views and the pool tokens
        // forge-lint: disable-next-line(reentrancy-events)
        emit Moved(user, address(from), out0, out1, back0, back1);
    }

    /// @dev Escrow `amount0`/`amount1` across `user`'s plan by the router's skill weights, for `user`. Returns what was
    ///      not escrowed: everything if no curator in the plan is open, plus refused slices and rounding.
    function _redeposit(address user, uint256 amount0, uint256 amount1) internal returns (uint256, uint256) {
        UkiyoVault[] memory vaults = _plans[user];
        uint256[] memory w;
        try router.weights(vaults) returns (uint256[] memory weights_) {
            w = weights_;
        } catch {
            return (amount0, amount1); // every curator in the plan is locked out: hand the tokens back
        }
        uint256 used0 = 0;
        uint256 used1 = 0;
        for (uint256 i; i < vaults.length; ++i) {
            if (w[i] == 0) continue;
            uint256 x0 = amount0 * w[i] / 10_000;
            uint256 x1 = amount1 * w[i] / 10_000;
            if (x0 == 0 && x1 == 0) continue;
            UkiyoVault v = vaults[i];
            token0.forceApprove(address(v), x0);
            token1.forceApprove(address(v), x1);
            // a vault that cannot take its slice is skipped, and the slice goes back to the depositor
            try v.requestDepositFor(user, x0, x1) {
                used0 += x0;
                used1 += x1;
            } catch {
                token0.forceApprove(address(v), 0);
                token1.forceApprove(address(v), 0);
            }
        }
        return (amount0 - used0, amount1 - used1);
    }
}
// forge-lint: disable-end(reentrancy-no-eth)
// forge-lint: disable-end(require-revert-in-loop)
// forge-lint: disable-end(calls-loop)
