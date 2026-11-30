// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {UkiyoAutopilot} from "../src/UkiyoAutopilot.sol";
import {UkiyoSkillRouter} from "../src/UkiyoSkillRouter.sol";

/// @title DeployAutopilot
/// @notice Deploys `UkiyoAutopilot` beside an existing deployment, over its skill router, and records it in
///         `web/src/deployments/<chainId>.json`. It holds no state about the hook or the vaults, so nothing else needs
///         a redeploy.
contract DeployAutopilot is Script {
    /// @notice Deploys the autopilot over the deployment's skill router and writes its address into the file.
    function run() external {
        string memory path = string.concat("web/src/deployments/", vm.toString(block.chainid), ".json");
        UkiyoSkillRouter router = UkiyoSkillRouter(vm.parseJsonAddress(vm.readFile(path), ".skillRouter"));
        vm.startBroadcast();
        UkiyoAutopilot autopilot = new UkiyoAutopilot(router);
        vm.stopBroadcast();
        vm.writeJson(vm.toString(address(autopilot)), path, ".autopilot");
        console2.log("autopilot", address(autopilot));
    }
}
