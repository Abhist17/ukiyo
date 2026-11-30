// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {EdgeIncentives} from "../src/examples/EdgeIncentives.sol";
import {IUkiyoEdge} from "../src/interfaces/IUkiyoEdge.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @title DeployIncentives
/// @notice Deploys a demo `EdgeIncentives` program beside an existing deployment: a sponsor matching 10% of the Vol
///         Adaptive curator's new Edge in tUSD, funded with 100,000 test tUSD, paid to the curator. Records it in
///         `web/src/deployments/<chainId>.json` as `incentives`.
contract DeployIncentives is Script {
    /// @notice Deploys and funds the program and writes its address into the deployment file.
    function run() external {
        string memory path = string.concat("web/src/deployments/", vm.toString(block.chainid), ".json");
        string memory json = vm.readFile(path);
        address hook = vm.parseJsonAddress(json, ".hook");
        address usd = vm.parseJsonAddress(json, ".usd");
        address curator = vm.parseJsonAddress(json, ".curator");
        uint256 sleeve = vm.parseJsonUint(json, ".vaults[3].sleeveId");
        vm.startBroadcast();
        EdgeIncentives program = new EdgeIncentives(IUkiyoEdge(hook), IERC20(usd), sleeve, curator, 0.1e18);
        IMintable(usd).mint(address(program), 100_000e18);
        vm.stopBroadcast();
        vm.writeJson(vm.toString(address(program)), path, ".incentives");
        console2.log("incentives", address(program));
    }
}
