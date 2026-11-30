// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {IUkiyoEdge} from "../interfaces/IUkiyoEdge.sol";

/// @title EdgeIncentives
/// @author Abhist Kamle
/// @notice An example integration: liquidity incentives paid for skill instead of volume. A sponsor (a token team
///         that wants deep, healthy liquidity, a DAO, a grants program) funds this contract with a reward token, and it
///         pays one curator `rewardPerEdge` for every unit of new Edge it earns. Nothing for fee volume, nothing for a
///         losing stretch, and nothing twice: losses must be earned back before rewards resume, as with a high-water
///         mark. Today's liquidity mining pays for volume, which is exactly what arbitrage generates.
/// @dev Reads the score only through `IUkiyoEdge`, without importing the hook or Uniswap v4. Edge moves only when the
///      hook books a block, so no single transaction can raise the Edge it then claims on. Anyone may call `claim`;
///      the reward always goes to `recipient`.
contract EdgeIncentives {
    using SafeERC20 for IERC20;

    /// @notice The Ukiyo hook, read through its interface.
    IUkiyoEdge public immutable ukiyo;

    /// @notice The token rewards are paid in.
    IERC20 public immutable reward;

    /// @notice The sleeve (curator) this program rewards.
    uint256 public immutable sleeveId;

    /// @notice Who receives the rewards (the curator, or its vault so depositors share them).
    address public immutable recipient;

    /// @notice Reward paid per unit of Edge, scaled by 1e18 (Edge is in raw units of the pool's token1).
    uint256 public immutable rewardPerEdge;

    /// @notice The Edge already rewarded: the high-water mark new rewards are measured from.
    int256 public paidUpTo;

    /// @notice New Edge `gain` above the mark earned `amount` of the reward.
    event Claimed(uint256 gain, uint256 amount);

    /// @notice Rewards need somewhere to go.
    error ZeroRecipient();

    /// @param ukiyo_ The hook, as `IUkiyoEdge`.
    /// @param reward_ The reward token.
    /// @param sleeveId_ The curator to reward.
    /// @param recipient_ Where rewards go.
    /// @param rewardPerEdge_ Reward per unit of Edge, scaled by 1e18.
    constructor(IUkiyoEdge ukiyo_, IERC20 reward_, uint256 sleeveId_, address recipient_, uint256 rewardPerEdge_) {
        if (recipient_ == address(0)) revert ZeroRecipient();
        ukiyo = ukiyo_;
        reward = reward_;
        sleeveId = sleeveId_;
        recipient = recipient_;
        rewardPerEdge = rewardPerEdge_;
        // only Edge earned from now on counts, never the curator's past
        paidUpTo = ukiyo_.edge(sleeveId_);
    }

    /// @notice What `claim` would pay now, before the funded balance caps it.
    function claimable() public view returns (uint256) {
        int256 e = ukiyo.edge(sleeveId);
        if (e <= paidUpTo) return 0;
        // e > paidUpTo, so the difference is positive
        // forge-lint: disable-next-line(unsafe-typecast)
        return Math.mulDiv(uint256(e - paidUpTo), rewardPerEdge, 1e18);
    }

    /// @notice Pay the rewards for Edge earned above the mark, up to the funded balance, and raise the mark.
    /// @return amount The reward paid.
    function claim() external returns (uint256 amount) {
        int256 e = ukiyo.edge(sleeveId);
        if (e <= paidUpTo) return 0;
        // e > paidUpTo, so the difference is positive
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 gain = uint256(e - paidUpTo);
        paidUpTo = e;
        amount = Math.min(Math.mulDiv(gain, rewardPerEdge, 1e18), reward.balanceOf(address(this)));
        // the only external calls before this are views (the hook's Edge and the reward balance)
        // forge-lint: disable-next-line(reentrancy-events)
        emit Claimed(gain, amount);
        if (amount != 0) reward.safeTransfer(recipient, amount);
    }
}
