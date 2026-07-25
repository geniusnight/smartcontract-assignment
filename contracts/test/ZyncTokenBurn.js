const { expect } = require("chai");
const hre = require("hardhat");

describe("ZyncToken - burn", function () {
  async function deployWithBalance(amount) {
    const [owner, holder, spender] = await hre.ethers.getSigners();
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();
    await token.mintTo(holder.address, amount);
    return { token, owner, holder, spender };
  }

  it("lets a holder burn their own tokens", async function () {
    const amount = hre.ethers.parseEther("100");
    const burnAmount = hre.ethers.parseEther("40");
    const { token, holder } = await deployWithBalance(amount);

    const supplyBefore = await token.totalSupply();

    await expect(token.connect(holder).burn(burnAmount))
      .to.emit(token, "Burned")
      .withArgs(holder.address, burnAmount);

    expect(await token.balanceOf(holder.address)).to.equal(amount - burnAmount);
    expect(await token.totalSupply()).to.equal(supplyBefore - burnAmount);
  });

  it("reverts when burning more than the caller's balance", async function () {
    const amount = hre.ethers.parseEther("10");
    const { token, holder } = await deployWithBalance(amount);

    await expect(
      token.connect(holder).burn(amount + 1n)
    ).to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
  });

  it("lets an approved spender burnFrom with sufficient allowance", async function () {
    const amount = hre.ethers.parseEther("100");
    const burnAmount = hre.ethers.parseEther("30");
    const { token, holder, spender } = await deployWithBalance(amount);

    await token.connect(holder).approve(spender.address, burnAmount);

    await expect(token.connect(spender).burnFrom(holder.address, burnAmount))
      .to.emit(token, "Burned")
      .withArgs(holder.address, burnAmount);

    expect(await token.balanceOf(holder.address)).to.equal(amount - burnAmount);
    expect(await token.allowance(holder.address, spender.address)).to.equal(0n);
  });

  it("reverts burnFrom when the spender has no/insufficient allowance", async function () {
    const amount = hre.ethers.parseEther("100");
    const { token, holder, spender } = await deployWithBalance(amount);

    await expect(
      token.connect(spender).burnFrom(holder.address, hre.ethers.parseEther("1"))
    ).to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");
  });

  it("frees up mintable supply after a burn (MAX_SUPPLY semantics)", async function () {
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();
    const [owner, holder] = await hre.ethers.getSigners();

    const maxSupply = await token.MAX_SUPPLY();
    // mint the full supply
    await token.mintTo(holder.address, maxSupply);
    expect(await token.totalSupply()).to.equal(maxSupply);

    // minting any more should now fail (cap reached)
    await expect(token.mintTo(owner.address, 1n)).to.be.revertedWithCustomError(
      token,
      "CapExceeded"
    );

    // burn some tokens, which should free up room again , i think its good logical 
    const burnAmount = hre.ethers.parseEther("1000");
    await token.connect(holder).burn(burnAmount);
    expect(await token.totalSupply()).to.equal(maxSupply - burnAmount);

    // now minting up to the freed amount should succeed
    await expect(token.mintTo(owner.address, burnAmount)).to.not.be.reverted;
    expect(await token.totalSupply()).to.equal(maxSupply);
  });
});
