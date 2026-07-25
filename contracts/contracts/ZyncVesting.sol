// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// ZyncVesting — linear token vesting with a cliff for ZYNC (or any ERC20)
/// Admin funds the contract and creates one vesting schedule per
///beneficiary,Beneficiaries call `release()` to claim tokens that
///have vested linearly between `start + cliff` and `start + duration`.
contract ZyncVesting is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct VestingSchedule {
        uint256 totalAmount; // total tokens allocated to this schedule
        uint256 released; // tokens already claimed
        uint64 start; // vesting start timestamp
        uint64 cliff; // seconds after `start` before anything can be released
        uint64 duration; // seconds after `start` until fully vested
        bool exists;
    }

    IERC20 public immutable token;

    /// Sum of every schedule's totalAmount ever created, used to make sure
    /// the contract never allocates more than it has actually been funded with.
    uint256 public totalAllocated;

    mapping(address => VestingSchedule) private _schedules; //this is neccessary for security 

    event Funded(address indexed from, uint256 amount);
    event ScheduleCreated(
        address indexed beneficiary,
        uint256 amount,
        uint64 start,
        uint64 cliff,
        uint64 duration
    );
    event TokensReleased(address indexed beneficiary, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error ScheduleAlreadyExists();
    error NoSchedule();
    error InvalidSchedule();
    error InsufficientUnallocatedBalance();
    error NothingToRelease();

    constructor(address tokenAddress, address initialOwner) Ownable(initialOwner) {
        if (tokenAddress == address(0)) revert ZeroAddress();
        token = IERC20(tokenAddress);
    }

    /// Pull `amount` tokens from the caller into this contract as
    /// vesting reserve. Caller must have approved this contract first.
    function fund(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    ///  Create a linear vesting schedule for `beneficiary`
    /// beneficiary Address that will be able to call `release()`
    /// amount Total tokens to vest, released linearly over `duration`
    ///  start Unix timestamp the vesting clock starts counting from
    ///  cliff Seconds after `start` before any tokens can be released
    ///  duration Seconds after `start` until the full amount is vested
    function createVestingSchedule(
        address beneficiary,
        uint256 amount,
        uint64 start,
        uint64 cliff,
        uint64 duration
    ) external onlyOwner {
        if (beneficiary == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (duration == 0 || cliff > duration) revert InvalidSchedule();
        if (_schedules[beneficiary].exists) revert ScheduleAlreadyExists();

        uint256 newTotalAllocated = totalAllocated + amount;
        if (newTotalAllocated > token.balanceOf(address(this))) {
            revert InsufficientUnallocatedBalance();
        }
        totalAllocated = newTotalAllocated;

        _schedules[beneficiary] = VestingSchedule({
            totalAmount: amount,
            released: 0,
            start: start,
            cliff: cliff,
            duration: duration,
            exists: true
        });

        emit ScheduleCreated(beneficiary, amount, start, cliff, duration);
    }

    /// Claim all currently-vested, unreleased tokens for the caller.
    function release() external nonReentrant {
        VestingSchedule storage schedule = _schedules[msg.sender];
        if (!schedule.exists) revert NoSchedule();

        uint256 releasable = _releasableAmount(schedule);
        if (releasable == 0) revert NothingToRelease();

        // Effects before interaction: prevents double-claiming and re-entrancy
        // from being able to claim the same tokens twice.
        schedule.released += releasable; // this is important thing for security i will talk that in ama mr mark

        token.safeTransfer(msg.sender, releasable);
        emit TokensReleased(msg.sender, releasable);
    }

    /// View helper: tokens currently claimable by `beneficiary`.
    function releasableAmount(address beneficiary) external view returns (uint256) {
        VestingSchedule storage schedule = _schedules[beneficiary];
        if (!schedule.exists) return 0;
        return _releasableAmount(schedule);
    }

    /// View helper: full schedule details for `beneficiary`.
    function vestingScheduleOf(
        address beneficiary
    )
        external
        view
        returns (
            uint256 totalAmount,
            uint256 released,
            uint64 start,
            uint64 cliff,
            uint64 duration,
            bool exists
        )
    {
        VestingSchedule storage s = _schedules[beneficiary];
        return (s.totalAmount, s.released, s.start, s.cliff, s.duration, s.exists);
    }

    function _releasableAmount(VestingSchedule storage schedule) private view returns (uint256) {
        return _vestedAmount(schedule) - schedule.released;
    }

    function _vestedAmount(VestingSchedule storage schedule) private view returns (uint256) {
        uint256 cliffTime = uint256(schedule.start) + uint256(schedule.cliff);
        if (block.timestamp < cliffTime) {
            return 0;
        }
        uint256 endTime = uint256(schedule.start) + uint256(schedule.duration);
        if (block.timestamp >= endTime) {
            return schedule.totalAmount;
        }
        return (schedule.totalAmount * (block.timestamp - schedule.start)) / schedule.duration;
    }
}
