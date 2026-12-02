// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ReportCheckout} from "../contracts/AgentRailCheckout.sol";

interface Vm {
    function addr(uint256 key) external returns (address);
    function sign(uint256 key, bytes32 digest) external returns (uint8, bytes32, bytes32);
    function prank(address sender) external;
    function warp(uint256 timestamp) external;
    function expectRevert(bytes4 reason) external;
    function expectEmit(bool, bool, bool, bool, address) external;
}

contract MockRegistry {
    mapping(uint256 => address) public ownerOf;
    mapping(address => uint256) public balanceOf;
    function mint(address to, uint256 id) external { ownerOf[id] = to; balanceOf[to] += 1; }
}

contract MockUSDC {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public discounted;
    function mint(address account, uint256 amount) external { balanceOf[account] += amount; }
    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }
    function setDiscounted() external { discounted = true; }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += discounted ? amount - 1 : amount;
        return true;
    }
}

contract ReportCheckoutTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 private constant PRICE = 1 ether;
    uint256 private constant SELLER_KEY = 101;
    address private seller;
    address private buyer;
    ReportCheckout private checkout;
    MockRegistry private registry;
    MockUSDC private token;
    ReportCheckout.Offer private offer;
    bytes private signature;

    event ReportPaid(bytes32 indexed reportHash, address indexed payer, address indexed payee,
        uint256 agentTokenId, uint256 amount, bytes32 offerDigest);

    function setUp() public {
        seller = vm.addr(SELLER_KEY);
        buyer = vm.addr(102);
        registry = new MockRegistry();
        token = new MockUSDC();
        checkout = new ReportCheckout(address(registry), address(token));
        registry.mint(seller, 9);
        registry.mint(buyer, 14);
        token.mint(buyer, 3 * PRICE);
        offer = ReportCheckout.Offer(seller, 9, keccak256("atlas.ai"), sha256("first report"), PRICE, uint64(block.timestamp + 1 days));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(SELLER_KEY, checkout.offerDigest(offer));
        signature = abi.encodePacked(r, s, v);
    }

    function approve(uint256 amount) private {
        vm.prank(buyer);
        token.approve(address(checkout), amount);
    }

    function testPaysSellerDirectlyAndEmitsReceipt() public {
        approve(PRICE);
        bytes32 digest = checkout.offerDigest(offer);
        vm.expectEmit(true, true, true, true, address(checkout));
        emit ReportPaid(offer.reportHash, buyer, seller, 9, PRICE, digest);
        vm.prank(buyer);
        checkout.pay(offer, signature);
        require(token.balanceOf(seller) == PRICE);
        require(token.balanceOf(buyer) == 2 * PRICE);
        require(token.balanceOf(address(checkout)) == 0);
        require(token.allowance(buyer, address(checkout)) == 0);
        require(checkout.paid(seller, offer.reportHash, buyer));
    }

    function testRejectsDuplicate() public {
        approve(PRICE);
        vm.prank(buyer);
        checkout.pay(offer, signature);
        approve(PRICE);
        vm.expectRevert(ReportCheckout.AlreadyPaid.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
    }

    function testRejectsWalletWithoutAgentID() public {
        address stranger = vm.addr(404);
        vm.expectRevert(ReportCheckout.InvalidBuyer.selector);
        vm.prank(stranger);
        checkout.pay(offer, signature);
    }

    function testRejectsWrongSeller() public {
        offer.agentTokenId = 14;
        vm.expectRevert(ReportCheckout.InvalidSeller.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
    }

    function testRejectsAlteredOffer() public {
        offer.amount = 2 * PRICE;
        vm.expectRevert(ReportCheckout.InvalidSignature.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
    }

    function testRejectsExpiredOffer() public {
        vm.warp(offer.expiresAt);
        vm.expectRevert(ReportCheckout.ExpiredOffer.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
    }

    function testRejectsInsufficientAndExcessAllowance() public {
        approve(PRICE - 1);
        vm.expectRevert(ReportCheckout.ExactAllowanceRequired.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
        approve(PRICE + 1);
        vm.expectRevert(ReportCheckout.ExactAllowanceRequired.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
    }

    function testShortTransferRevertsPaymentAndState() public {
        approve(PRICE);
        token.setDiscounted();
        vm.expectRevert(ReportCheckout.IncorrectTransfer.selector);
        vm.prank(buyer);
        checkout.pay(offer, signature);
        require(!checkout.paid(seller, offer.reportHash, buyer));
        require(token.balanceOf(seller) == 0);
        require(token.allowance(buyer, address(checkout)) == PRICE);
    }
}
