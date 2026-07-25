const { expect } = require("chai");
const hre = require("hardhat");

describe("ZyncToken - events", function () {
  it("emits MintPriceUpdated with previous and new price on setMintPrice", async function () {
    const price = hre.ethers.parseEther("0.001");
    const newPrice = hre.ethers.parseEther("0.002");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    await expect(token.setMintPrice(newPrice))
      .to.emit(token, "MintPriceUpdated")
      .withArgs(price, newPrice);
  });

  it("emits TreasuryMinted with recipient and amount on mintTo", async function () {
    const price = hre.ethers.parseEther("0.001");
    const amount = hre.ethers.parseEther("50");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();
    const [, recipient] = await hre.ethers.getSigners();

    await expect(token.mintTo(recipient.address, amount))
      .to.emit(token, "TreasuryMinted")
      .withArgs(recipient.address, amount);
  });

  it("emits Withdrawn with owner and withdrawn amount on withdraw", async function () {
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();
    const [owner, buyer] = await hre.ethers.getSigners();

    await token.connect(buyer).mintWithEth({ value: price });
    const contractBalance = await hre.ethers.provider.getBalance(await token.getAddress());

    await expect(token.withdraw())
      .to.emit(token, "Withdrawn")
      .withArgs(owner.address, contractBalance);
  });
});
