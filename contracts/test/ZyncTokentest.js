const { expect } = require("chai");
const hre = require("hardhat");

describe("ZyncToken", function () {
  it("mints ZYNC for ETH at the public price", async function () {
    const [, buyer] = await hre.ethers.getSigners();
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    const tx = await token.connect(buyer).mintWithEth({ value: price });
    await tx.wait();

    const bal = await token.balanceOf(buyer.address);
    expect(bal).to.equal(hre.ethers.parseEther("1"));
    expect(await hre.ethers.provider.getBalance(await token.getAddress())).to.equal(price);
  });

  it("reverts deployment with a zero initial price", async function () {
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    await expect(Z.deploy(0)).to.be.revertedWithCustomError(Z, "ZeroPrice");
  });

  it("prevents the owner from setting a zero mint price", async function () {
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    await expect(token.setMintPrice(0)).to.be.revertedWithCustomError(token, "ZeroPrice");

    // price is unchanged and mintWithEth is still usable — never bricked
    expect(await token.mintPriceWei()).to.equal(price);
    const [, buyer] = await hre.ethers.getSigners();
    await expect(token.connect(buyer).mintWithEth({ value: price })).to.not.be.reverted;
  });

  it("allows the owner to update the price to a valid non-zero value", async function () {
    const price = hre.ethers.parseEther("0.001");
    const newPrice = hre.ethers.parseEther("0.002");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    await expect(token.setMintPrice(newPrice))
      .to.emit(token, "MintPriceUpdated")
      .withArgs(price, newPrice);
    expect(await token.mintPriceWei()).to.equal(newPrice);
  });

  it("refunds excess ETH when msg.value doesn't divide evenly by price (rounding remainder)", async function () {
    const [, buyer] = await hre.ethers.getSigners();

    // Pick a price that does NOT evenly divide 1e18 so integer division in
    // the contract leaves a wei-level remainder that must be refunded

    const price = 3n; // 3 wei per full (1e18) token
    const sent = 10n; // 10 wei sent
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    // Mirror the contract's own integer math to get the expected values.
    const expectedTokens = (sent * 10n ** 18n) / price; // 3333333333333333333
    const expectedCost = (expectedTokens * price) / 10n ** 18n; // 9
    const expectedRefund = sent - expectedCost; // 1
    expect(expectedRefund).to.be.greaterThan(0n); //sanity: this case truly rounds(this is important so xuz lead to math logic attack that i have seen)

    const balBefore = await hre.ethers.provider.getBalance(buyer.address);
    const tx = await token.connect(buyer).mintWithEth({ value: sent });
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    const balAfter = await hre.ethers.provider.getBalance(buyer.address);

    expect(await token.balanceOf(buyer.address)).to.equal(expectedTokens);
    // buyer's balance should drop by exactly cost + gas (excess refunded)
    expect(balBefore - balAfter).to.equal(expectedCost + gasCost);

    // contract only retains the actual cost, not the full sent amount
    expect(await hre.ethers.provider.getBalance(await token.getAddress())).to.equal(expectedCost);
  });

  it("reverts with ZeroAmount when msg.value is too small to buy any tokens", async function () {
    const [, buyer] = await hre.ethers.getSigners();
    // Price bigger than 1e18 wei per token so 1 wei buys a fractional
    // amount that floors to exactly 0 tokens.
    const price = hre.ethers.parseEther("2");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    await expect(
      token.connect(buyer).mintWithEth({ value: 1n })
    ).to.be.revertedWithCustomError(token, "ZeroAmount");
  });


  it("reverts with ZeroAmount when msg.value is 0", async function () {
    const [, buyer] = await hre.ethers.getSigners();
    const price = hre.ethers.parseEther("0.001");
    const Z = await hre.ethers.getContractFactory("ZyncToken");
    const token = await Z.deploy(price);
    await token.waitForDeployment();

    await expect(
      token.connect(buyer).mintWithEth({ value: 0 })
    ).to.be.revertedWithCustomError(token, "ZeroAmount");
  });
});
