// SCRIPT TO UNSTAKE GP NFTS FROM DAODAO

import { MnemonicKey, LCDClient, Wallet, MsgExecuteContract, Coins, Fee } from '@terra-money/terra.js';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// Configuration
const lcdConfig = {
  URL: 'https://terra-rest.publicnode.com',
  chainID: 'phoenix-1',
  isClassic: false,
};

const lcd = new LCDClient(lcdConfig);

// Contract addresses
const GALACTIC_PUNKS_CONTRACT = 'terra16ds898j530kn4nnlc7xlj6hcxzqpcxxk4mj8gkcl3vswksu6s3zszs8kp2';
const STAKING_CONTRACT = 'terra1rm4fdgf3a94d79k2r4mwy4eefx86purhf6xu8dxque2yh98lmhdsafnk2h';

// Load wallet mnemonics from environment
const WALLET_MNEMONICS = process.env.WALLET_MNEMONICS
  ? process.env.WALLET_MNEMONICS.split('\n').filter(m => m.trim())
  : [];

// Query owned (unstaked) NFTs
async function queryOwnedNFTs(walletAddress: string): Promise<string[]> {
  try {
    const query = {
      tokens: {
        owner: walletAddress,
        limit: 100,
      },
    };

    const response = (await lcd.wasm.contractQuery(GALACTIC_PUNKS_CONTRACT, query)) as { tokens?: string[] };
    return response?.tokens || [];
  } catch (error) {
    console.error(`Error querying owned NFTs for ${walletAddress}:`, error);
    return [];
  }
}

// Query staked NFTs for a wallet
async function queryStakedNFTs(walletAddress: string): Promise<string[]> {
  try {
    // Query the staking contract for NFTs staked by this address
    const query = {
      staked_nfts: {
        address: walletAddress,
      },
    };

    const response = (await lcd.wasm.contractQuery(STAKING_CONTRACT, query)) as string[] | { token_ids?: string[] };

    // Response might be an array directly or an object with token_ids
    if (Array.isArray(response)) {
      return response;
    } else if (response && typeof response === 'object' && 'token_ids' in response) {
      return response.token_ids || [];
    }
    return [];
  } catch (error) {
    console.error(`Error querying staked NFTs for ${walletAddress}:`, error);
    return [];
  }
}

// Unstake NFTs
async function unstakeNFTs(wallet: Wallet, tokenIds: string[]): Promise<string | null> {
  try {
    const unstakeMsg = new MsgExecuteContract(
      wallet.key.accAddress,
      STAKING_CONTRACT,
      {
        unstake: {
          token_ids: tokenIds,
        },
      },
      new Coins([])
    );

    // Estimate fee
    const accountInfo = await lcd.auth.accountInfo(wallet.key.accAddress);
    const txOptions = {
      msgs: [unstakeMsg],
      gasPrices: { uluna: 0.02 },
      gasAdjustment: 1.4,
    };

    const fee = await lcd.tx.estimateFee(
      [
        {
          sequenceNumber: await wallet.sequence(),
          publicKey: wallet.key.publicKey,
        },
      ],
      txOptions
    );

    // Create and sign transaction
    const tx = await wallet.createAndSignTx({
      msgs: [unstakeMsg],
      fee,
      memo: '',
    });

    // Broadcast transaction
    const result = await lcd.tx.broadcast(tx);
    return result.txhash;
  } catch (error) {
    console.error(`Error unstaking NFTs:`, error);
    return null;
  }
}

// Main function
async function processAllWallets() {
  console.log('========== GALACTIC PUNKS UNSTAKING PROCESS ==========');
  console.log(`Processing ${WALLET_MNEMONICS.length} wallets...\n`);

  const results = [];
  let totalStakedNFTs = 0;
  let walletsWithStakedNFTs = 0;
  let successfulUnstakes = 0;

  for (let i = 0; i < WALLET_MNEMONICS.length; i++) {
    const mnemonic = WALLET_MNEMONICS[i];

    try {
      // Create wallet
      const mnemonicKey = new MnemonicKey({ mnemonic });
      const wallet = new Wallet(lcd, mnemonicKey);
      const address = wallet.key.accAddress;

      console.log(`\n[Wallet ${i + 1}/${WALLET_MNEMONICS.length}] ${address}`);

      // Query owned NFTs
      const ownedNFTs = await queryOwnedNFTs(address);
      console.log(`  Owned NFTs: ${ownedNFTs.length > 0 ? ownedNFTs.join(', ') : 'None'}`);

      // Query staked NFTs
      const stakedNFTs = await queryStakedNFTs(address);
      console.log(`  Staked NFTs: ${stakedNFTs.length > 0 ? stakedNFTs.join(', ') : 'None'}`);

      if (stakedNFTs.length > 0) {
        totalStakedNFTs += stakedNFTs.length;
        walletsWithStakedNFTs++;

        // Only unstake if wallet has no owned NFTs (as requested)
        if (ownedNFTs.length === 0) {
          console.log(`  🔄 Unstaking ${stakedNFTs.length} NFT(s)...`);
          const txHash = await unstakeNFTs(wallet, stakedNFTs);

          if (txHash) {
            console.log(`  ✅ Unstake successful! Tx: ${txHash}`);
            successfulUnstakes++;
            results.push({
              index: i + 1,
              address,
              ownedNFTs: ownedNFTs.length,
              stakedNFTs: stakedNFTs.length,
              unstaked: true,
              txHash,
            });
          } else {
            console.log(`  ❌ Unstake failed`);
            results.push({
              index: i + 1,
              address,
              ownedNFTs: ownedNFTs.length,
              stakedNFTs: stakedNFTs.length,
              unstaked: false,
              error: 'Transaction failed',
            });
          }
        } else {
          console.log(`  ⚠️  Skipping unstake - wallet has owned NFTs`);
          results.push({
            index: i + 1,
            address,
            ownedNFTs: ownedNFTs.length,
            stakedNFTs: stakedNFTs.length,
            unstaked: false,
            reason: 'Has owned NFTs',
          });
        }
      } else {
        results.push({
          index: i + 1,
          address,
          ownedNFTs: ownedNFTs.length,
          stakedNFTs: 0,
          unstaked: false,
          reason: 'No staked NFTs',
        });
      }

      // Delay to avoid rate limiting
      if (i < WALLET_MNEMONICS.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    } catch (error) {
      console.error(`[Wallet ${i + 1}] Error:`, error);
      results.push({
        index: i + 1,
        address: 'Error',
        error,
      });
    }
  }

  // Summary
  console.log('\n========== SUMMARY ==========');
  console.log(`Total wallets processed: ${WALLET_MNEMONICS.length}`);
  console.log(`Wallets with staked NFTs: ${walletsWithStakedNFTs}`);
  console.log(`Total staked NFTs found: ${totalStakedNFTs}`);
  console.log(`Successful unstakes: ${successfulUnstakes}`);

  if (successfulUnstakes > 0) {
    console.log('\nSuccessfully unstaked from:');
    results
      .filter((r) => r.unstaked === true)
      .forEach((r) => {
        console.log(`  Wallet ${r.index}: ${r.stakedNFTs} NFT(s) unstaked - Tx: ${r.txHash}`);
      });
  }

  return results;
}

// Run the process
processAllWallets().catch(console.error);
