// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";


/// @title ZyncToken — ZYNC utility token for AureLexa (Zync)
/// @notice Public mint: send ETH at `mintPriceWei` per 1 full token (18 decimals).
///         Owner can treasury-mint, set price, and withdraw sale proceeds.
contract ZyncToken is ERC20, Ownable, ReentrancyGuard {
    uint256 public constant MAX_SUPPLY = 1_000_000_000 * 10 ** 18;
    /// Price in wei for 1e18 wei of tokens (one full ZYNC with 18 decimals).
    uint256 public mintPriceWei;
    error CapExceeded();
    error ZeroAmount();
    error ZeroPrice();
    event MintPriceUpdated(uint256 indexed previousPrice, uint256 indexed newPrice);
    event Burned(address indexed from, uint256 amount);
    event TreasuryMinted(address indexed to, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    constructor(uint256 initialMintPriceWei) ERC20("Zync", "ZYNC") Ownable(msg.sender) {
        if (initialMintPriceWei == 0) revert ZeroPrice();
        mintPriceWei = initialMintPriceWei;
    }
    /// Update the public mint price.Zero is rejected — a zero price exact **
    /// would permanently brick `mintWithEth` (every call would revert)**
    ///so we fail fast here instead of bricking the sale or uncorrect calculate later (when it devide to 0 it lead to bricking)
    function setMintPrice(uint256 newPriceWei) external onlyOwner {
        if (newPriceWei == 0) revert ZeroPrice();
        emit MintPriceUpdated(mintPriceWei, newPriceWei);
        mintPriceWei = newPriceWei; 
    }
    /// @notice Treasury / airdrops — does not require ETH; capped by MAX_SUPPLY.
    function mintTo(address to, uint256 amount) external onlyOwner {
        if (totalSupply() + amount > MAX_SUPPLY) revert CapExceeded();
        _mint(to, amount);
        emit TreasuryMinted(to, amount);
    }
    /// @notice Destroy your own tokens.
    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
        emit Burned(msg.sender, amount);
    }

    /// @notice Destroy tokens from `account` using the caller's allowance.
    function burnFrom(address account, uint256 amount) external {
        _spendAllowance(account, msg.sender, amount);
        _burn(account, amount);
        emit Burned(account, amount);
    }

    /// @notice Buy ZYNC with native currency on the same chain.
    ///         Any ETH beyond the cost of the largest whole-token amount
    ///         purchasable with msg.value is refunded to the caller.
    function mintWithEth() external payable nonReentrant {
        // Defensive: mintPriceWei can no longer be set to 0 (see setMintPrice
        // and the constructor guard), but keep the check as a belt-and-braces
        // safeguard against a mis-deployed/upgraded state.
        if (mintPriceWei == 0) revert ZeroPrice();
        if (msg.value == 0) revert ZeroAmount();
        uint256 tokenAmount = (msg.value * 10 ** 18) / mintPriceWei;
        if (tokenAmount == 0) revert ZeroAmount();
        if (totalSupply() + tokenAmount > MAX_SUPPLY) revert CapExceeded();
        uint256 costWei = (tokenAmount * mintPriceWei) / 10 ** 18;
        _mint(msg.sender, tokenAmount);
        uint256 refund = msg.value - costWei;
        if (refund > 0) {
            (bool ok, ) = payable(msg.sender).call{value: refund}("");
            require(ok, "refund failed");
        }
    }
    function withdraw() external onlyOwner nonReentrant {
        uint256 amount = address(this).balance;
        (bool ok, ) = payable(owner()).call{value: amount}("");
        require(ok, "withdraw failed");
        emit Withdrawn(owner(), amount);
    }
    receive() external payable {
        revert("use mintWithEth");
    }
}
