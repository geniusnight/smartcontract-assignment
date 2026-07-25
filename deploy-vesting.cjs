// Deploys ZyncVesting pointed at an already-deployed ZyncToken.
// Usage: npx hardhat run deploy-vesting.cjs --network <network>
// i should Set TOKEN_ADDRESS to ZyncToken address before running or edit the constant below :

const hre = require("hardhat");

async function main() {
  const TOKEN_ADDRESS = process.env.TOKEN_ADDRESS || "";
  if (!TOKEN_ADDRESS) {
    throw new Error("Set TOKEN_ADDRESS env var to your deployed ZyncToken address");
  }

  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying ZyncVesting with account:", deployer.address);

  const Vesting = await hre.ethers.getContractFactory("ZyncVesting");
  const vesting = await Vesting.deploy(TOKEN_ADDRESS, deployer.address);
  await vesting.waitForDeployment();

  console.log("ZyncVesting deployed to:", await vesting.getAddress());
  console.log("Vesting token:", TOKEN_ADDRESS);
  console.log("Vesting owner:", deployer.address);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
