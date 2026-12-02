// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IAgentID {
    function ownerOf(uint256 tokenId) external view returns (address);
    function balanceOf(address account) external view returns (uint256);
}

interface IPaymentToken {
    function allowance(address owner, address spender) external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Settles seller-signed report offers directly from buyer to seller.
contract ReportCheckout {
    struct Offer {
        address payee;
        uint256 agentTokenId;
        bytes32 agentNameHash;
        bytes32 reportHash;
        uint256 amount;
        uint64 expiresAt;
    }

    error InvalidOffer();
    error ExpiredOffer();
    error InvalidSeller();
    error InvalidSignature();
    error InvalidBuyer();
    error AlreadyPaid();
    error ExactAllowanceRequired();
    error IncorrectTransfer();

    event ReportPaid(
        bytes32 indexed reportHash,
        address indexed payer,
        address indexed payee,
        uint256 agentTokenId,
        uint256 amount,
        bytes32 offerDigest
    );

    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    );
    bytes32 private constant OFFER_TYPEHASH = keccak256(
        "Offer(address payee,uint256 agentTokenId,bytes32 agentNameHash,bytes32 reportHash,uint256 amount,uint64 expiresAt)"
    );
    uint256 private constant SECP256K1_HALF_ORDER =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    IAgentID public immutable agentID;
    IPaymentToken public immutable paymentToken;
    mapping(address payee => mapping(bytes32 reportHash => mapping(address payer => bool))) public paid;

    constructor(address registry, address token) {
        if (registry.code.length == 0 || token.code.length == 0) revert InvalidOffer();
        agentID = IAgentID(registry);
        paymentToken = IPaymentToken(token);
    }

    function offerDigest(Offer calldata offer) public view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(
            DOMAIN_TYPEHASH, keccak256("AgentRail"), keccak256("1"), block.chainid, address(this)
        ));
        bytes32 payload = keccak256(abi.encode(
            OFFER_TYPEHASH, offer.payee, offer.agentTokenId, offer.agentNameHash,
            offer.reportHash, offer.amount, offer.expiresAt
        ));
        return keccak256(abi.encodePacked(hex"1901", domain, payload));
    }

    function verifiedOffer(Offer calldata offer, bytes calldata signature) public view returns (bytes32 digest) {
        if (offer.payee == address(0) || offer.reportHash == bytes32(0) ||
            offer.agentNameHash == bytes32(0) || offer.amount == 0) revert InvalidOffer();
        if (block.timestamp >= offer.expiresAt) revert ExpiredOffer();
        if (agentID.ownerOf(offer.agentTokenId) != offer.payee) revert InvalidSeller();

        digest = offerDigest(offer);
        if (signature.length != 65) revert InvalidSignature();
        bytes32 r = bytes32(signature[0:32]);
        bytes32 s = bytes32(signature[32:64]);
        uint8 v = uint8(signature[64]);
        if (v < 2) v += 27;
        if (uint256(s) > SECP256K1_HALF_ORDER || (v != 27 && v != 28) ||
            ecrecover(digest, v, r, s) != offer.payee) revert InvalidSignature();
    }

    function pay(Offer calldata offer, bytes calldata signature) external {
        bytes32 digest = verifiedOffer(offer, signature);
        address payer = msg.sender;
        if (payer == offer.payee || agentID.balanceOf(payer) == 0) revert InvalidBuyer();
        if (paid[offer.payee][offer.reportHash][payer]) revert AlreadyPaid();
        if (paymentToken.allowance(payer, address(this)) != offer.amount) revert ExactAllowanceRequired();

        paid[offer.payee][offer.reportHash][payer] = true;
        uint256 beforeBalance = paymentToken.balanceOf(offer.payee);
        if (!paymentToken.transferFrom(payer, offer.payee, offer.amount) ||
            paymentToken.balanceOf(offer.payee) != beforeBalance + offer.amount) revert IncorrectTransfer();

        emit ReportPaid(offer.reportHash, payer, offer.payee, offer.agentTokenId, offer.amount, digest);
    }
}

contract AgentRailCheckout is ReportCheckout {
    error MainnetRequired();
    address public constant AGENT_ID = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address public constant USDC = 0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d;

    constructor() ReportCheckout(AGENT_ID, USDC) {
        if (block.chainid != 56) revert MainnetRequired();
    }
}
