// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {EdgeIncentives} from "../src/examples/EdgeIncentives.sol";
import {IUkiyoEdge} from "../src/interfaces/IUkiyoEdge.sol";

/// @notice A stand-in for the hook's read side, with Edge set by the test.
contract MockEdge {
    mapping(uint256 => int256) public edge;

    function set(uint256 id, int256 e) external {
        edge[id] = e;
    }
}

/// @title EdgeIncentivesTest
/// @notice The example integration pays for new Edge only: nothing for losses, nothing twice, capped by its funding.
contract EdgeIncentivesTest is Test {
    MockEdge internal score;
    MockERC20 internal reward;
    EdgeIncentives internal program;
    address internal curator = makeAddr("curator");

    function setUp() public {
        score = new MockEdge();
        reward = new MockERC20("Reward", "RWD", 18);
        score.set(0, 500e18); // the curator's past, which the program never pays for
        program = new EdgeIncentives(IUkiyoEdge(address(score)), IERC20(address(reward)), 0, curator, 2e18);
        reward.mint(address(program), 1000e18);
    }

    /// @notice Rewards follow new Edge, at the set rate, from the program's start.
    function test_paysForNewEdgeOnly() public {
        assertEq(program.claim(), 0, "nothing earned yet");
        score.set(0, 510e18);
        assertEq(program.claimable(), 20e18);
        assertEq(program.claim(), 20e18, "10 of Edge at 2 each");
        assertEq(reward.balanceOf(curator), 20e18);
        assertEq(program.claim(), 0, "never twice");
    }

    /// @notice A losing stretch pays nothing, and must be earned back before rewards resume.
    function test_lossesMustBeEarnedBack() public {
        score.set(0, 510e18);
        program.claim();
        score.set(0, 490e18);
        assertEq(program.claim(), 0, "nothing for a loss");
        score.set(0, 505e18);
        assertEq(program.claim(), 0, "still below the mark");
        score.set(0, 515e18);
        assertEq(program.claim(), 10e18, "only the Edge above the old high");
    }

    /// @notice Rewards stop at what the sponsor funded.
    function test_cappedByFunding() public {
        score.set(0, 2000e18);
        assertEq(program.claim(), 1000e18, "everything funded, no more");
        assertEq(reward.balanceOf(address(program)), 0);
    }
}
