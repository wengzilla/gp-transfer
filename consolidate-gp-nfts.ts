import { MnemonicKey, LCDClient, MsgExecuteContract, Fee, Wallet, Coins } from '@terra-money/terra.js';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Type definitions
interface TokensResponse {
  tokens: string[];
}

interface TransferResult {
  tokenId: string;
  success: boolean;
  txhash?: string;
  error?: string;
}

// Configuration
const lcdConfig = {
  URL: 'https://terra-rest.publicnode.com', // Polkachu's Terra LCD endpoint
  chainID: 'phoenix-1',
  isClassic: false,
};

const lcd = new LCDClient(lcdConfig);

// Galactic Punks NFT contract address
const GALACTIC_PUNKS_CONTRACT = 'terra16ds898j530kn4nnlc7xlj6hcxzqpcxxk4mj8gkcl3vswksu6s3zszs8kp2'; // Terra Galactic Punks contract

// Configuration options
const USE_BATCH_TRANSFERS = false; // Set to true to batch multiple NFT transfers in a single transaction
const MAX_BATCH_SIZE = 5; // Maximum number of NFTs to transfer in a single batch

// DESTINATION WALLET - Load from environment
const DESTINATION_MNEMONIC = process.env.DESTINATION_MNEMONIC || '';

if (!DESTINATION_MNEMONIC) {
  console.error('❌ DESTINATION_MNEMONIC not found in environment variables!');
  console.error('Please add DESTINATION_MNEMONIC to your .env file');
  process.exit(1);
}

// Source wallets - can be loaded from environment or defined here
const SOURCE_MNEMONICS = process.env.WALLET_MNEMONICS
  ? process.env.WALLET_MNEMONICS.split('\n').filter((m) => m.trim())
  : [];

// Get destination wallet
async function getDestinationWallet() {
  const mnemonicKey = new MnemonicKey({ mnemonic: DESTINATION_MNEMONIC });
  const wallet = new Wallet(lcd, mnemonicKey);
  const address = wallet.key.accAddress;
  console.log(`Destination wallet address: ${address}`);
  return address;
}

// Query NFTs owned by a wallet
async function queryNFTsForWallet(walletAddress: string): Promise<string[]> {
  try {
    // Query for tokens owned by this address
    const query = {
      tokens: {
        owner: walletAddress,
        // You can add pagination here if needed
        limit: 100, // Adjust if wallets might have more NFTs
      },
    };

    const response = (await lcd.wasm.contractQuery(GALACTIC_PUNKS_CONTRACT, query)) as TokensResponse;

    // The response should contain a list of token IDs
    if (response && response.tokens) {
      return response.tokens;
    }

    return [];
  } catch (error) {
    console.error(`Error querying NFTs for ${walletAddress}:`, error);
    return [];
  }
}

// Batch transfer multiple NFTs in a single transaction
async function batchTransferNFTs(
  wallet: Wallet,
  destinationAddress: string,
  tokenIds: string[]
): Promise<{ success: boolean; txhash?: string; error?: string; transferred: number }> {
  try {
    const sourceAddress = wallet.key.accAddress;

    // Create messages for all NFT transfers
    const msgs = tokenIds.map(
      (tokenId) =>
        new MsgExecuteContract(
          sourceAddress,
          GALACTIC_PUNKS_CONTRACT,
          {
            transfer_nft: {
              recipient: destinationAddress,
              token_id: tokenId,
            },
          },
          new Coins([])
        )
    );

    // Estimate fee for batch transaction
    const txOptions = {
      msgs: msgs,
      gasPrices: { uluna: 0.02 },
      gasAdjustment: 1.4,
    };

    let fee: Fee;
    try {
      fee = await lcd.tx.estimateFee(
        [
          {
            sequenceNumber: await wallet.sequence(),
            publicKey: wallet.key.publicKey,
          },
        ],
        txOptions
      );
    } catch (feeError) {
      console.error(`  ❌ Failed to estimate fee for batch transfer:`, feeError);
      // Fallback to estimated fee based on number of NFTs
      const gasLimit = 200000 + tokenIds.length * 100000; // Base + per NFT
      fee = new Fee(gasLimit, `${gasLimit * 0.02}uluna`);
      console.log(`  ⚠️  Using fallback fee for batch transfer`);
    }

    // Create and sign the transaction
    const tx = await wallet.createAndSignTx({
      msgs: msgs,
      fee: fee,
      memo: `Batch consolidating ${tokenIds.length} GP NFTs`,
    });

    // Broadcast the transaction
    const result = await lcd.tx.broadcast(tx);

    // Check if transaction was successful
    if ('code' in result && result.code !== 0) {
      const errorMsg = result.raw_log || 'Batch transaction failed without error message';
      console.error(`  ❌ Batch transfer failed:`, errorMsg);
      return { success: false, error: errorMsg, transferred: 0 };
    } else if (!result.txhash) {
      console.error(`  ❌ Batch transfer failed: No transaction hash received`);
      return { success: false, error: 'No transaction hash received', transferred: 0 };
    } else {
      console.log(`  ✅ Successfully batch transferred ${tokenIds.length} NFTs. TxHash:`, result.txhash);
      return { success: true, txhash: result.txhash, transferred: tokenIds.length };
    }
  } catch (error: any) {
    console.error(`  ❌ Error in batch transfer:`, error.message || error);
    return { success: false, error: error.message || String(error), transferred: 0 };
  }
}

// Transfer NFTs from source wallet to destination (with optional batching)
async function transferNFTs(
  sourceMnemonic: string,
  sourceIndex: number,
  destinationAddress: string,
  tokenIds: string[],
  useBatching: boolean = false
) {
  if (tokenIds.length === 0) {
    console.log(`[Wallet ${sourceIndex + 1}] No NFTs to transfer`);
    return { success: true, transferred: 0 };
  }

  try {
    // Create source wallet
    const mnemonicKey = new MnemonicKey({ mnemonic: sourceMnemonic });
    const wallet = new Wallet(lcd, mnemonicKey);
    const sourceAddress = wallet.key.accAddress;

    console.log(`[Wallet ${sourceIndex + 1}] Transferring ${tokenIds.length} NFTs from ${sourceAddress}`);
    console.log(`  Token IDs: ${tokenIds.join(', ')}`);
    console.log(`  Using ${useBatching ? 'batch' : 'individual'} transfer mode`);

    // Use batch transfer if enabled
    if (useBatching) {
      // Split into batches if we have many NFTs
      const batches: string[][] = [];
      for (let i = 0; i < tokenIds.length; i += MAX_BATCH_SIZE) {
        batches.push(tokenIds.slice(i, i + MAX_BATCH_SIZE));
      }

      let totalTransferred = 0;
      const allErrors: string[] = [];
      const allTxHashes: string[] = [];

      for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
        const batch = batches[batchIndex];
        console.log(`  Processing batch ${batchIndex + 1}/${batches.length} with ${batch.length} NFTs`);

        const batchResult = await batchTransferNFTs(wallet, destinationAddress, batch);
        if (batchResult.success) {
          totalTransferred += batchResult.transferred;
          if (batchResult.txhash) allTxHashes.push(batchResult.txhash);
        } else {
          if (batchResult.error) allErrors.push(`Batch ${batchIndex + 1}: ${batchResult.error}`);
        }

        // Delay between batches
        if (batchIndex < batches.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }

      return {
        success: totalTransferred > 0,
        transferred: totalTransferred,
        total: tokenIds.length,
        txhashes: allTxHashes,
        errors: allErrors.length > 0 ? allErrors : undefined,
      };
    }

    const results: TransferResult[] = [];

    // Transfer each NFT individually
    for (const tokenId of tokenIds) {
      try {
        // Construct the transfer message
        const executeMsg = {
          transfer_nft: {
            recipient: destinationAddress,
            token_id: tokenId,
          },
        };

        // Create the message
        const msg = new MsgExecuteContract(sourceAddress, GALACTIC_PUNKS_CONTRACT, executeMsg, new Coins([]));

        // Estimate fee dynamically
        const txOptions = {
          msgs: [msg],
          gasPrices: { uluna: 0.02 },
          gasAdjustment: 1.4,
        };

        let fee: Fee;
        try {
          fee = await lcd.tx.estimateFee(
            [
              {
                sequenceNumber: await wallet.sequence(),
                publicKey: wallet.key.publicKey,
              },
            ],
            txOptions
          );
        } catch (feeError) {
          console.error(`  ❌ Failed to estimate fee for NFT #${tokenId}:`, feeError);
          // Fallback to hardcoded fee if estimation fails
          fee = new Fee(500000, '10000uluna');
          console.log(`  ⚠️  Using fallback fee for NFT #${tokenId}`);
        }

        // Create and sign the transaction
        const tx = await wallet.createAndSignTx({
          msgs: [msg],
          fee: fee,
          memo: `Consolidating GP NFT #${tokenId}`,
        });

        // Broadcast the transaction
        const result = await lcd.tx.broadcast(tx);

        // Check if transaction was successful
        // Terra.js v3 returns different types based on success/failure
        if ('code' in result && result.code !== 0) {
          const errorMsg = result.raw_log || 'Transaction failed without error message';
          console.error(`  ❌ Failed to transfer NFT #${tokenId}:`, errorMsg);
          results.push({ tokenId, success: false, error: errorMsg });
        } else if (!result.txhash) {
          console.error(`  ❌ Failed to transfer NFT #${tokenId}: No transaction hash received`);
          results.push({ tokenId, success: false, error: 'No transaction hash received' });
        } else {
          console.log(`  ✅ Successfully transferred NFT #${tokenId}. TxHash:`, result.txhash);
          results.push({ tokenId, success: true, txhash: result.txhash });
        }

        // Small delay between transfers
        await new Promise((resolve) => setTimeout(resolve, 1500));
      } catch (error) {
        console.error(`  ❌ Error transferring NFT #${tokenId}:`, error);
        results.push({ tokenId, success: false, error });
      }
    }

    const successful = results.filter((r) => r.success).length;
    return {
      success: true,
      transferred: successful,
      total: tokenIds.length,
      results,
    };
  } catch (error) {
    console.error(`[Wallet ${sourceIndex + 1}] Error in transfer process:`, error);
    return { success: false, transferred: 0, error };
  }
}

// Main consolidation function
async function consolidateAllNFTs() {
  console.log('========== GALACTIC PUNKS NFT CONSOLIDATION ==========');
  console.log(`Processing ${SOURCE_MNEMONICS.length} source wallets...`);

  // Get destination address
  const destinationAddress = await getDestinationWallet();

  const summaryResults = [];
  let totalNFTsFound = 0;
  let totalNFTsTransferred = 0;

  // Process each source wallet
  for (let i = 0; i < SOURCE_MNEMONICS.length; i++) {
    const mnemonic = SOURCE_MNEMONICS[i];

    try {
      // Create wallet to get address
      const mnemonicKey = new MnemonicKey({ mnemonic });
      const wallet = new Wallet(lcd, mnemonicKey);
      const sourceAddress = wallet.key.accAddress;

      console.log(`\n[Wallet ${i + 1}/${SOURCE_MNEMONICS.length}] Checking ${sourceAddress}...`);

      // Query NFTs for this wallet
      const nftIds = await queryNFTsForWallet(sourceAddress);

      if (nftIds.length === 0) {
        console.log(`  No Galactic Punks NFTs found.`);
        summaryResults.push({
          wallet: sourceAddress,
          index: i + 1,
          nftsFound: 0,
          nftsTransferred: 0,
          success: true,
        });
        continue;
      }

      console.log(`  Found ${nftIds.length} Galactic Punks NFT(s)`);
      totalNFTsFound += nftIds.length;

      // Transfer NFTs (with optional batching based on configuration)
      const transferResult = await transferNFTs(mnemonic, i, destinationAddress, nftIds, USE_BATCH_TRANSFERS);

      totalNFTsTransferred += transferResult.transferred || 0;

      summaryResults.push({
        wallet: sourceAddress,
        index: i + 1,
        nftsFound: nftIds.length,
        nftsTransferred: transferResult.transferred || 0,
        success: transferResult.success,
        results: transferResult.results,
      });

      // Delay before next wallet
      if (i < SOURCE_MNEMONICS.length - 1) {
        console.log(`  Waiting before processing next wallet...`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    } catch (error) {
      console.error(`[Wallet ${i + 1}] Error processing wallet:`, error);
      summaryResults.push({
        wallet: `Wallet ${i + 1}`,
        index: i + 1,
        nftsFound: 0,
        nftsTransferred: 0,
        success: false,
        error,
      });
    }
  }

  // Final summary
  console.log('\n========== FINAL SUMMARY ==========');
  console.log(`Destination wallet: ${destinationAddress}`);
  console.log(`Total wallets processed: ${SOURCE_MNEMONICS.length}`);
  console.log(`Total NFTs found: ${totalNFTsFound}`);
  console.log(`Total NFTs successfully transferred: ${totalNFTsTransferred}`);

  if (totalNFTsFound > totalNFTsTransferred) {
    console.log(`\n⚠️  Warning: ${totalNFTsFound - totalNFTsTransferred} NFTs failed to transfer`);
    console.log('Failed transfers:');
    summaryResults.forEach((result) => {
      if (result.nftsFound > result.nftsTransferred) {
        console.log(`  Wallet ${result.index}: ${result.nftsFound - result.nftsTransferred} failed`);
        if (result.results) {
          result.results
            .filter((r) => !r.success)
            .forEach((r) => {
              console.log(`    - Token #${r.tokenId}: ${r.error}`);
            });
        }
      }
    });
  }

  console.log('\n✅ Consolidation process complete!');

  // Verify final balance
  console.log('\nVerifying destination wallet balance...');
  const finalNFTs = await queryNFTsForWallet(destinationAddress);
  console.log(`Destination wallet now holds ${finalNFTs.length} Galactic Punks NFTs`);
  if (finalNFTs.length > 0) {
    console.log(`Token IDs: ${finalNFTs.join(', ')}`);
  }
}

// Run the consolidation
consolidateAllNFTs().catch(console.error);
