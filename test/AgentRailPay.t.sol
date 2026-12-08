// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AgentRailPay} from "../contracts/AgentRailPay.sol";

interface Vm {
    function prank(address sender) external;
    function expectRevert(bytes4 reason) external;
    function expectEmit(bool, bool, bool, bool, address) external;
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata url) external returns (uint256);
}

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function allowance(address, address) external view returns (uint256);
}

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address a, uint256 v) external { balanceOf[a] += v; }
    function approve(address s, uint256 v) external returns (bool) { allowance[msg.sender][s] = v; return true; }
    function transferFrom(address f, address t, uint256 v) external returns (bool) {
        if (allowance[f][msg.sender] < v || balanceOf[f] < v) return false;
        allowance[f][msg.sender] -= v; balanceOf[f] -= v; balanceOf[t] += v; return true;
    }
}

contract MockRegistry {
    mapping(address => uint256) public balanceOf;
    function mint(address a) external { balanceOf[a] = 1; }
}

contract AgentRailPayTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    event Paid(bytes32 indexed requestId, address indexed payer, address indexed payee, uint256 amount, bool payerHasAgentId);

    MockToken token;
    MockRegistry registry;
    AgentRailPay rail;
    address payer = address(0xA11CE);
    address payee = address(0xB0B);
    bytes32 constant RID = bytes32(uint256(0x1234) << 128);

    function setUp() public {
        token = new MockToken();
        registry = new MockRegistry();
        rail = new AgentRailPay(address(token), address(registry));
        token.mint(payer, 10 ether);
        registry.mint(payer);
    }

    function test_pays_directly_and_emits() public {
        vm.prank(payer); token.approve(address(rail), 1e16);
        vm.expectEmit(true, true, true, true, address(rail));
        emit Paid(RID, payer, payee, 1e16, true);
        vm.prank(payer); rail.pay(RID, payee, 1e16);
        require(token.balanceOf(payee) == 1e16, "payee");
        require(token.balanceOf(address(rail)) == 0, "custody");
        require(rail.isPaid(RID, payee, 1e16), "paid");
        require(rail.paidBy(rail.paymentKey(RID, payee, 1e16)) == payer, "payer");
    }

    function test_rejects_double_payment() public {
        vm.prank(payer); token.approve(address(rail), 2e16);
        vm.prank(payer); rail.pay(RID, payee, 1e16);
        vm.expectRevert(AgentRailPay.AlreadyPaid.selector);
        vm.prank(payer); rail.pay(RID, payee, 1e16);
    }

    function test_rejects_without_allowance() public {
        vm.expectRevert(AgentRailPay.TransferFailed.selector);
        vm.prank(payer); rail.pay(RID, payee, 1e16);
        require(!rail.isPaid(RID, payee, 1e16), "state rolled back");
    }

    function test_rejects_invalid_input() public {
        vm.expectRevert(AgentRailPay.InvalidPayment.selector);
        vm.prank(payer); rail.pay(bytes32(0), payee, 1);
        vm.expectRevert(AgentRailPay.InvalidPayment.selector);
        vm.prank(payer); rail.pay(RID, address(0), 1);
        vm.expectRevert(AgentRailPay.InvalidPayment.selector);
        vm.prank(payer); rail.pay(RID, payee, 0);
        vm.expectRevert(AgentRailPay.InvalidPayment.selector);
        vm.prank(payer); rail.pay(RID, payer, 1);
    }

    function test_payer_without_agent_id_still_pays() public {
        address other = address(0xC0FFEE);
        token.mint(other, 1e16);
        vm.prank(other); token.approve(address(rail), 1e16);
        vm.expectEmit(true, true, true, true, address(rail));
        emit Paid(RID, other, payee, 1e16, false);
        vm.prank(other); rail.pay(RID, payee, 1e16);
    }
}

/// Run with: forge test --match-contract AgentRailPayForkTest --fork-url <BSC RPC>
contract AgentRailPayForkTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant USDC = 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d;
    address constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    // happy.ai owner (holds an Agent ID) and random.ai owner, both real BSC addresses.
    address constant AGENT = 0xfd4Fd710b16de131c5c1E1a835Bbf1ea185d548A;
    address constant PAYEE = 0x1d5F31b495d327A2F985ed46e6a7b8762A7c02c2;
    address constant WHALE = 0x5a52E96BAcdaBb82fd05763E25335261B270Efcb; // Binance hot wallet (USDC whale)

    function test_fork_real_usdc_payment() public {
        if (USDC.code.length == 0) return; // not on a BSC fork
        AgentRailPay rail = new AgentRailPay(USDC, REGISTRY);
        uint256 amount = 1e16;
        bytes32 rid = bytes32(uint256(0xb9e9d76e2ab4414996d1f3b4531dcedc) << 128);
        uint256 before = IERC20(USDC).balanceOf(PAYEE);
        require(IERC20(USDC).balanceOf(WHALE) >= amount, "whale");
        vm.prank(WHALE); IERC20(USDC).approve(address(rail), amount);
        vm.prank(WHALE); rail.pay(rid, PAYEE, amount);
        require(IERC20(USDC).balanceOf(PAYEE) == before + amount, "payee received");
        require(IERC20(USDC).balanceOf(address(rail)) == 0, "no custody");
        require(IERC20(USDC).allowance(WHALE, address(rail)) == 0, "allowance used");
        require(rail.hasAgentId(AGENT), "agent id detected");
        require(!rail.hasAgentId(WHALE), "whale has no agent id");
        vm.expectRevert(AgentRailPay.AlreadyPaid.selector);
        vm.prank(WHALE); rail.pay(rid, PAYEE, amount);
    }
}
