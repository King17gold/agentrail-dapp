// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IUSDC {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IAgentIDRegistry {
    function balanceOf(address account) external view returns (uint256);
}

/// @title AgentRailPay
/// @notice Pays an AgentRail payment request in USDC directly from the payer to the payee.
///         The contract never holds funds, has no owner and cannot be upgraded.
///         Each (requestId, payee, amount) can be settled once.
contract AgentRailPay {
    error InvalidPayment();
    error AlreadyPaid();
    error TransferFailed();

    /// @param payerHasAgentId true when the payer holds a Binance Agent ID (.ai) at payment time.
    event Paid(bytes32 indexed requestId, address indexed payer, address indexed payee, uint256 amount, bool payerHasAgentId);

    IUSDC public immutable usdc;
    IAgentIDRegistry public immutable agentIdRegistry;

    /// @dev keccak256(abi.encode(requestId, payee, amount)) => payer
    mapping(bytes32 key => address payer) public paidBy;

    constructor(address usdc_, address agentIdRegistry_) {
        if (usdc_.code.length == 0 || agentIdRegistry_.code.length == 0) revert InvalidPayment();
        usdc = IUSDC(usdc_);
        agentIdRegistry = IAgentIDRegistry(agentIdRegistry_);
    }

    function paymentKey(bytes32 requestId, address payee, uint256 amount) public pure returns (bytes32) {
        return keccak256(abi.encode(requestId, payee, amount));
    }

    function isPaid(bytes32 requestId, address payee, uint256 amount) external view returns (bool) {
        return paidBy[paymentKey(requestId, payee, amount)] != address(0);
    }

    /// @notice True when `account` holds a Binance Agent ID. Never reverts.
    function hasAgentId(address account) public view returns (bool) {
        try agentIdRegistry.balanceOf(account) returns (uint256 balance) {
            return balance > 0;
        } catch {
            return false;
        }
    }

    /// @notice Pays `amount` USDC (18 decimals) from msg.sender to `payee` for `requestId`.
    ///         The payer must first approve this contract for at least `amount`.
    function pay(bytes32 requestId, address payee, uint256 amount) external {
        if (requestId == bytes32(0) || payee == address(0) || payee == msg.sender || amount == 0) revert InvalidPayment();
        bytes32 key = paymentKey(requestId, payee, amount);
        if (paidBy[key] != address(0)) revert AlreadyPaid();
        paidBy[key] = msg.sender;

        (bool ok, bytes memory data) =
            address(usdc).call(abi.encodeCall(IUSDC.transferFrom, (msg.sender, payee, amount)));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert TransferFailed();

        emit Paid(requestId, msg.sender, payee, amount, hasAgentId(msg.sender));
    }
}
