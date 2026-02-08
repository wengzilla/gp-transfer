import { MnemonicKey, LCDClient, MsgExecuteContract, Fee, Wallet } from '@terra-money/terra.js';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Configuration
const lcdConfig = {
  URL: 'https://terra-rest.publicnode.com', // Polkachu's Terra LCD endpoint
  chainID: 'phoenix-1',
  isClassic: false,
};

const lcd = new LCDClient(lcdConfig);

// Contract address for claiming
const claimContractAddress = 'terra1gva55py8t605gjp3t4hc84jru2a8v36umf744mvxnl0xn0fk9ttsff4hf2';

// Load wallet mnemonics from environment
const walletMnemonics = process.env.WALLET_MNEMONICS
  ? process.env.WALLET_MNEMONICS.split('\n').filter(m => m.trim())
  : [];

// Claim configuration
const claimId = 1; // The claim ID from your example

async function claimForWallet(mnemonic: string, walletIndex: number) {
  try {
    // Create wallet from mnemonic
    const mnemonicKey = new MnemonicKey({ mnemonic });
    const wallet = new Wallet(lcd, mnemonicKey);
    const senderAddress = wallet.key.accAddress;

    console.log(`\n[Wallet ${walletIndex + 1}] Processing wallet: ${senderAddress}`);

    let accountInfo;
    let sequence;

    try {
      // Get account info for sequence number
      accountInfo = await lcd.auth.accountInfo(senderAddress);
      sequence = accountInfo.getSequenceNumber();
    } catch (accError: any) {
      // If account doesn't exist or has no sequence, use 0
      console.log(`[Wallet ${walletIndex + 1}] Could not fetch account info, using sequence 0`);
      sequence = 0;
    }

    console.log(`[Wallet ${walletIndex + 1}] Account sequence: ${sequence}`);

    // Construct the execute message for claiming
    const executeMsg = {
      claim: {
        id: claimId,
      },
    };

    // Create the message
    const msg = new MsgExecuteContract(senderAddress, claimContractAddress, executeMsg);

    // Define fee (using values from your example)
    const fee = new Fee(486490, '9730uluna');

    // Create and sign the transaction
    const tx = await wallet.createAndSignTx({
      msgs: [msg],
      fee: fee,
      memo: '',
    });

    // Broadcast the transaction
    const result = await lcd.tx.broadcast(tx);

    // Check if transaction was successful
    if ('code' in result && result.code !== 0) {
      console.error(`[Wallet ${walletIndex + 1}] Transaction failed:`, result.raw_log);
      return { wallet: senderAddress, success: false, error: result.raw_log };
    } else {
      console.log(`[Wallet ${walletIndex + 1}] Transaction successful! TxHash:`, result.txhash);
      return { wallet: senderAddress, success: true, txhash: result.txhash };
    }
  } catch (error) {
    console.error(`[Wallet ${walletIndex + 1}] Error executing transaction:`, error);
    return { wallet: `Wallet ${walletIndex + 1}`, success: false, error: error };
  }
}

async function claimForAllWallets() {
  console.log(`Starting claim process for ${walletMnemonics.length} wallets...`);
  console.log(`Contract: ${claimContractAddress}`);
  console.log(`Claim ID: ${claimId}`);

  const results = [];

  // Process wallets sequentially to avoid rate limiting
  for (let i = 0; i < walletMnemonics.length; i++) {
    const result = await claimForWallet(walletMnemonics[i], i);
    results.push(result);

    // Add a small delay between transactions to avoid rate limiting
    if (i < walletMnemonics.length - 1) {
      console.log(`Waiting 2 seconds before next transaction...`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  // Summary
  console.log('\n========== SUMMARY ==========');
  const successful = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);

  console.log(`Total wallets processed: ${results.length}`);
  console.log(`Successful: ${successful.length}`);
  console.log(`Failed: ${failed.length}`);

  if (successful.length > 0) {
    console.log('\nSuccessful transactions:');
    successful.forEach((r) => {
      console.log(`  - ${r.wallet}: ${r.txhash}`);
    });
  }

  if (failed.length > 0) {
    console.log('\nFailed transactions:');
    failed.forEach((r) => {
      console.log(`  - ${r.wallet}: ${r.error}`);
    });
  }
}

// Run the script
claimForAllWallets().catch(console.error);
