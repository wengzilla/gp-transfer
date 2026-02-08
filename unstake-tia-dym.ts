import { DirectSecp256k1HdWallet } from "@cosmjs/proto-signing";
import { SigningStargateClient, coin, QueryClient, setupStakingExtension } from "@cosmjs/stargate";
import { Tendermint37Client } from "@cosmjs/tendermint-rpc";
import * as dotenv from "dotenv";

// Load environment variables
dotenv.config();

// Chain configurations
const CHAINS = {
  CELESTIA: {
    name: "Celestia",
    token: "TIA",
    rpc: process.env.CELESTIA_RPC || "https://celestia-rpc.publicnode.com",
    chainId: "celestia",
    prefix: "celestia",
    denom: "utia",
    decimals: 6, // 1 TIA = 1,000,000 utia
    unbondingDays: 21,
    defaultGas: "250000",
    defaultFee: "7500", // 0.0075 TIA
  },
  DYMENSION: {
    name: "Dymension",
    token: "DYM",
    rpc: process.env.DYMENSION_RPC || "https://dymension-rpc.publicnode.com",
    chainId: "dymension_1100-1",
    prefix: "dym",
    denom: "udym",
    decimals: 6, // 1 DYM = 1,000,000 udym
    unbondingDays: 21,
    defaultGas: "250000",
    defaultFee: "7500", // 0.0075 DYM
  }
};

// Load wallet mnemonics from environment (same as Terra wallets)
const walletMnemonics = process.env.WALLET_MNEMONICS
  ? process.env.WALLET_MNEMONICS.split('\n').filter(m => m.trim())
  : [];

interface DelegationInfo {
  validator: string;
  amount: string;
  denom: string;
}

interface UnstakeResult {
  walletIndex: number;
  address: string;
  chain: string;
  validator: string;
  amount: string;
  success: boolean;
  txHash?: string;
  error?: string;
}

// Query all delegations for an address
async function queryDelegations(
  rpc: string,
  address: string
): Promise<DelegationInfo[]> {
  try {
    // Create Tendermint client
    const tmClient = await Tendermint37Client.connect(rpc);

    // Create QueryClient with staking extension
    const queryClient = QueryClient.withExtensions(tmClient, setupStakingExtension);

    // Query delegations
    const response = await queryClient.staking.delegatorDelegations(address);

    // Disconnect
    tmClient.disconnect();

    if (!response.delegationResponses || response.delegationResponses.length === 0) {
      return [];
    }

    const delegations = response.delegationResponses.map((delegation: any) => ({
      validator: delegation.delegation?.validatorAddress || '',
      amount: delegation.balance?.amount || '0',
      denom: delegation.balance?.denom || '',
    }));

    return delegations;
  } catch (error) {
    console.log(`    Error querying delegations: ${error}`);
    return [];
  }
}

// Query unbonding delegations
async function queryUnbondingDelegations(
  rpc: string,
  address: string
): Promise<any[]> {
  try {
    // Create Tendermint client
    const tmClient = await Tendermint37Client.connect(rpc);

    // Create QueryClient with staking extension
    const queryClient = QueryClient.withExtensions(tmClient, setupStakingExtension);

    // Query unbonding delegations
    const response = await queryClient.staking.delegatorUnbondingDelegations(address);

    // Disconnect
    tmClient.disconnect();

    return response.unbondingResponses || [];
  } catch (error) {
    console.log(`    No unbonding delegations found`);
    return [];
  }
}

// Unstake from a specific validator
async function unstakeFromValidator(
  client: SigningStargateClient,
  address: string,
  validatorAddress: string,
  amount: string,
  denom: string,
  chainConfig: typeof CHAINS.CELESTIA
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  try {
    const amountCoin = coin(amount, denom);

    // Set fee
    const fee = {
      amount: [coin(chainConfig.defaultFee, denom)],
      gas: chainConfig.defaultGas,
    };

    console.log(`      Unstaking ${amount} ${denom} from ${validatorAddress.substring(0, 20)}...`);

    // Execute undelegation
    const result = await client.undelegateTokens(
      address,
      validatorAddress,
      amountCoin,
      fee,
      `Unstaking ${chainConfig.token}`
    );

    if (result.code === 0) {
      return { success: true, txHash: result.transactionHash };
    } else {
      return { success: false, error: (result as any).rawLog || 'Transaction failed' };
    }
  } catch (error: any) {
    return { success: false, error: error.message || String(error) };
  }
}

// Process unstaking for a single wallet on a specific chain
async function unstakeFromChain(
  mnemonic: string,
  walletIndex: number,
  chainConfig: typeof CHAINS.CELESTIA
): Promise<UnstakeResult[]> {
  const results: UnstakeResult[] = [];

  try {
    console.log(`\n  🔗 ${chainConfig.name} (${chainConfig.token}):`);

    // Create wallet with chain-specific prefix
    const wallet = await DirectSecp256k1HdWallet.fromMnemonic(mnemonic, {
      prefix: chainConfig.prefix,
    });

    const [account] = await wallet.getAccounts();
    console.log(`    Address: ${account.address}`);

    // Query all current delegations first
    const delegations = await queryDelegations(chainConfig.rpc, account.address);

    if (delegations.length === 0) {
      console.log(`    ✓ No active delegations found`);
      return results;
    }

    // Filter out delegations with zero or negligible amounts
    const validDelegations = delegations.filter(d => {
      const amount = parseInt(d.amount);
      return amount > 0;
    });

    if (validDelegations.length === 0) {
      console.log(`    ✓ No delegations with positive balance found`);
      return results;
    }

    console.log(`    Found ${validDelegations.length} delegation(s) with positive balance`);

    // Calculate total staked amount for this chain
    const totalStaked = validDelegations.reduce((sum, d) => sum + parseInt(d.amount), 0);
    const totalDisplay = (totalStaked / Math.pow(10, chainConfig.decimals)).toFixed(4);
    console.log(`    Total staked: ${totalDisplay} ${chainConfig.token}`);

    // Query unbonding delegations to check if already unbonding
    const unbonding = await queryUnbondingDelegations(chainConfig.rpc, account.address);
    if (unbonding.length > 0) {
      console.log(`    ⚠️  Already have ${unbonding.length} unbonding delegation(s):`);
      for (const unbond of unbonding) {
        console.log(`      Validator: ${unbond.validatorAddress?.substring(0, 20)}...`);
        for (const entry of unbond.entries || []) {
          const completionDate = new Date(entry.completionTime);
          const unbondingAmount = (parseInt(entry.balance) / Math.pow(10, chainConfig.decimals)).toFixed(4);
          console.log(`        Amount: ${unbondingAmount} ${chainConfig.token} - Completes: ${completionDate.toLocaleDateString()}`);
        }
      }
    }

    // Now connect with signing client for transactions
    const client = await SigningStargateClient.connectWithSigner(
      chainConfig.rpc,
      wallet
    );

    // Process each delegation with positive balance
    for (const delegation of validDelegations) {
      const displayAmount = (parseInt(delegation.amount) / Math.pow(10, chainConfig.decimals)).toFixed(4);
      console.log(`    📊 Delegation: ${displayAmount} ${chainConfig.token} staked with ${delegation.validator.substring(0, 20)}...`);

      // Unstake the full amount
      const result = await unstakeFromValidator(
        client,
        account.address,
        delegation.validator,
        delegation.amount,
        delegation.denom,
        chainConfig
      );

      if (result.success) {
        console.log(`      ✅ Success! Tx: ${result.txHash}`);
        results.push({
          walletIndex: walletIndex + 1,
          address: account.address,
          chain: chainConfig.name,
          validator: delegation.validator,
          amount: displayAmount + ' ' + chainConfig.token,
          success: true,
          txHash: result.txHash,
        });
      } else {
        console.log(`      ❌ Failed: ${result.error}`);
        results.push({
          walletIndex: walletIndex + 1,
          address: account.address,
          chain: chainConfig.name,
          validator: delegation.validator,
          amount: displayAmount + ' ' + chainConfig.token,
          success: false,
          error: result.error,
        });
      }

      // Small delay between unstaking from different validators
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    // Disconnect client
    client.disconnect();

  } catch (error: any) {
    console.log(`    ❌ Chain error: ${error.message || error}`);
    results.push({
      walletIndex: walletIndex + 1,
      address: 'Error',
      chain: chainConfig.name,
      validator: 'N/A',
      amount: '0',
      success: false,
      error: error.message || String(error),
    });
  }

  return results;
}

// Process a single wallet for both chains
async function processWallet(mnemonic: string, walletIndex: number): Promise<UnstakeResult[]> {
  console.log(`\n[Wallet ${walletIndex + 1}/${walletMnemonics.length}] Processing wallet...`);

  const allResults: UnstakeResult[] = [];

  // Process Celestia
  const celestiaResults = await unstakeFromChain(mnemonic, walletIndex, CHAINS.CELESTIA);
  allResults.push(...celestiaResults);

  // Small delay between chains
  await new Promise(resolve => setTimeout(resolve, 1500));

  // Process Dymension
  const dymensionResults = await unstakeFromChain(mnemonic, walletIndex, CHAINS.DYMENSION);
  allResults.push(...dymensionResults);

  return allResults;
}

// Main execution function
async function main() {
  if (walletMnemonics.length === 0) {
    console.error('❌ No wallets found! Please add WALLET_MNEMONICS to your .env file');
    console.error('\nExample .env format:');
    console.error('WALLET_MNEMONICS="word1 word2 ... word24');
    console.error('word1 word2 ... word24');
    console.error('word1 word2 ... word24"');
    console.error('\nNote: These are the same mnemonics you use for your Terra wallets.');
    process.exit(1);
  }

  console.log('========== TIA & DYM UNSTAKING PROCESS ==========');
  console.log(`Processing ${walletMnemonics.length} wallet(s)`);
  console.log(`Chains: Celestia (TIA) and Dymension (DYM)`);
  console.log(`\n⚠️  Important Notes:`);
  console.log(`  • Using same mnemonics as Terra wallets`);
  console.log(`  • Will only unstake if funds are actually staked`);
  console.log(`  • Unbonding period is 21 days for both chains`);
  console.log(`  • Tokens won't earn rewards during unbonding`);
  console.log('================================================\n');

  const allResults: UnstakeResult[] = [];

  // Process each wallet
  for (let i = 0; i < walletMnemonics.length; i++) {
    const walletResults = await processWallet(walletMnemonics[i], i);
    allResults.push(...walletResults);

    // Rate limiting between wallets
    if (i < walletMnemonics.length - 1) {
      console.log(`\nWaiting 2 seconds before next wallet...`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  // Print comprehensive summary
  console.log('\n========== SUMMARY ==========');
  console.log(`Total wallets processed: ${walletMnemonics.length}`);

  const successful = allResults.filter(r => r.success);
  const failed = allResults.filter(r => !r.success);

  console.log(`Total unstaking operations: ${allResults.length}`);
  console.log(`Successful: ${successful.length}`);
  console.log(`Failed: ${failed.length}`);

  // Summary by chain
  console.log('\n📊 By Chain:');
  for (const chain of ['Celestia', 'Dymension']) {
    const chainResults = allResults.filter(r => r.chain === chain);
    const chainSuccess = chainResults.filter(r => r.success);
    if (chainResults.length > 0) {
      console.log(`  ${chain}: ${chainSuccess.length}/${chainResults.length} successful`);
    }
  }

  // Successful transactions
  if (successful.length > 0) {
    console.log('\n✅ Successful Unstakes:');
    successful.forEach(r => {
      console.log(`  [Wallet ${r.walletIndex}] ${r.chain}: ${r.amount}`);
      console.log(`    Tx: ${r.txHash}`);
    });
  }

  // Failed transactions
  if (failed.length > 0) {
    console.log('\n❌ Failed Unstakes:');
    failed.forEach(r => {
      console.log(`  [Wallet ${r.walletIndex}] ${r.chain}: ${r.error}`);
    });
  }

  console.log('\n⏳ Remember: Tokens will be available after 21 days unbonding period');
  console.log('================================================');
}

// Run the script
main()
  .then(() => {
    console.log('\n✅ Script completed successfully!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });