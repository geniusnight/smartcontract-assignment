const { expect } = require("chai");
const hre = require("hardhat");

//record from start in the block 
async function currentTimestamp() {
  const block = await hre.ethers.provider.getBlock("latest");
  return block.timestamp;
}

describe("ZyncVesting", function () {
  async function deployFixture(fundAmount = hre.ethers.parseEther("1000")) { 
    const [owner, beneficiary, other] = await hre.ethers.getSigners();

    const price = hre.ethers.parseEther("0.001");
    const Token = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Token.deploy(price);
    await token.waitForDeployment();

    const Vesting = await hre.ethers.getContractFactory("ZyncVesting");
    const vesting = await Vesting.deploy(await token.getAddress(), owner.address);
    await vesting.waitForDeployment();

    // mint tokens to owner, then owner funds the vesting contract
    await token.mintTo(owner.address, fundAmount);
    await token.connect(owner).approve(await vesting.getAddress(), fundAmount);
    await vesting.connect(owner).fund(fundAmount);

    return { token, vesting, owner, beneficiary, other, fundAmount };
  }

  it("accepts funding via fund() and updates contract token balance", async function () {
    const { token, vesting, fundAmount } = await deployFixture();
    expect(await token.balanceOf(await vesting.getAddress())).to.equal(fundAmount);
  });

  it("creates a vesting schedule with the correct parameters", async function () {
    const { vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("100");
    const start = now;
    const cliff = 1000;
    const duration = 4000;

    await expect(
      vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, start, cliff, duration)
    )
      .to.emit(vesting, "ScheduleCreated")
      .withArgs(beneficiary.address, amount, start, cliff, duration);

    const schedule = await vesting.vestingScheduleOf(beneficiary.address);
    expect(schedule.totalAmount).to.equal(amount);
    expect(schedule.released).to.equal(0);
    expect(schedule.exists).to.equal(true);
  });

  it("reverts creating a schedule that exceeds the unallocated funded balance", async function () {
    const { vesting, owner, beneficiary, fundAmount } = await deployFixture();
    const now = await currentTimestamp();

    await expect(
      vesting
        .connect(owner)
        .createVestingSchedule(beneficiary.address, fundAmount + 1n, now, 0, 1000)
    ).to.be.revertedWithCustomError(vesting, "InsufficientUnallocatedBalance");
  });

  it("reverts creating a second schedule for the same beneficiary", async function () {
    const { vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("100");

    await vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, 0, 1000);
    await expect(
      vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, 0, 1000)
    ).to.be.revertedWithCustomError(vesting, "ScheduleAlreadyExists");
  });

  it("releases nothing before the cliff has passed", async function () {
    const { vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("100");
    const cliff = 10_000; // far in the future
    await vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, cliff, 20_000);

    expect(await vesting.releasableAmount(beneficiary.address)).to.equal(0);
    await expect(vesting.connect(beneficiary).release()).to.be.revertedWithCustomError(
      vesting,
      "NothingToRelease"
    );
  });

  it("releases tokens linearly between cliff and end of duration", async function () {
    const { token, vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("1000");
    const cliff = 100;
    const duration = 1000;
    await vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, cliff, duration);

    // move forward to the halfway point of the total duration (past the cliff)
    await hre.network.provider.send("evm_increaseTime", [500]);
    await hre.network.provider.send("evm_mine");

    const tx = await vesting.connect(beneficiary).release();
    const receipt = await tx.wait();
    const releasedEvent = receipt.logs
      .map((l) => {
        try {
          return vesting.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e && e.name === "TokensReleased");

    expect(releasedEvent).to.not.be.undefined;
    const releasedAmount = releasedEvent.args.amount;

    // roughly half of the total should have vested (allow small timestamp drift)
    const expectedApprox = amount / 2n;
    const tolerance = amount / 50n; // 2% tolerance for block timestamp drift
    expect(releasedAmount).to.be.closeTo(expectedApprox, tolerance);
    expect(await token.balanceOf(beneficiary.address)).to.equal(releasedAmount);
  });

  it("releases the full amount once duration has fully elapsed", async function () {
    const { token, vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("1000");
    await vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, 100, 1000);

    await hre.network.provider.send("evm_increaseTime", [2000]);
    await hre.network.provider.send("evm_mine");

    await vesting.connect(beneficiary).release();
    expect(await token.balanceOf(beneficiary.address)).to.equal(amount);
  });

  it("prevents double-claiming:a second release() with nothing new vested reverts", async function () {
    const { vesting, owner, beneficiary } = await deployFixture();
    const now = await currentTimestamp();
    const amount = hre.ethers.parseEther("1000");
    await vesting.connect(owner).createVestingSchedule(beneficiary.address, amount, now, 0, 1000);

    await hre.network.provider.send("evm_increaseTime", [2000]);
    await hre.network.provider.send("evm_mine");

    await vesting.connect(beneficiary).release(); //i set that to claims everything
    await expect(vesting.connect(beneficiary).release()).to.be.revertedWithCustomError(
      vesting,
      "NothingToRelease"
    );
  });

  it("reverts release() for an address with no schedule", async function () {
    const { vesting, other } = await deployFixture();
    await expect(vesting.connect(other).release()).to.be.revertedWithCustomError(
      vesting,
      "NoSchedule"
    );
  });
});
