import { MnemonicKey, LCDClient, Wallet } from '@terra-money/terra.js';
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

// Galactic Punks NFT contract address
const GALACTIC_PUNKS_CONTRACT = 'terra16ds898j530kn4nnlc7xlj6hcxzqpcxxk4mj8gkcl3vswksu6s3zszs8kp2';

// Load wallet mnemonics from environment
const WALLET_MNEMONICS = process.env.WALLET_MNEMONICS
  ? process.env.WALLET_MNEMONICS.split('\n').filter(m => m.trim())
  : [];

// Query NFTs owned by a wallet
async function queryNFTsForWallet(walletAddress: string): Promise<string[]> {
  try {
    // Query for tokens owned by this address
    const query = {
      tokens: {
        owner: walletAddress,
        limit: 100, // Adjust if wallets might have more NFTs
      },
    };

    const response = await lcd.wasm.contractQuery(GALACTIC_PUNKS_CONTRACT, query) as { tokens?: string[] };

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

// Main query function
async function queryAllWallets() {
  console.log('========== GALACTIC PUNKS NFT QUERY ==========');
  console.log(`Querying ${WALLET_MNEMONICS.length} wallets...\n`);

  const results = [];
  let totalNFTs = 0;
  let walletsWithNFTs = 0;

  for (let i = 0; i < WALLET_MNEMONICS.length; i++) {
    const mnemonic = WALLET_MNEMONICS[i];

    try {
      // Create wallet to get address
      const mnemonicKey = new MnemonicKey({ mnemonic });
      const wallet = new Wallet(lcd, mnemonicKey);
      const address = wallet.key.accAddress;

      console.log(`[Wallet ${i + 1}/${WALLET_MNEMONICS.length}] ${address}`);

      // Query NFTs for this wallet
      const nftIds = await queryNFTsForWallet(address);

      if (nftIds.length > 0) {
        console.log(`  ✅ Found ${nftIds.length} NFT(s): ${nftIds.join(', ')}`);
        totalNFTs += nftIds.length;
        walletsWithNFTs++;
      } else {
        console.log(`  ⚪ No NFTs found`);
      }

      results.push({
        index: i + 1,
        address,
        nftCount: nftIds.length,
        nftIds,
      });

      // Small delay to avoid rate limiting
      if (i < WALLET_MNEMONICS.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    } catch (error) {
      console.error(`[Wallet ${i + 1}] Error:`, error);
      results.push({
        index: i + 1,
        address: 'Error',
        nftCount: 0,
        nftIds: [],
        error,
      });
    }
  }

  // Summary
  console.log('\n========== SUMMARY ==========');
  console.log(`Total wallets queried: ${WALLET_MNEMONICS.length}`);
  console.log(`Wallets with NFTs: ${walletsWithNFTs}`);
  console.log(`Total NFTs found: ${totalNFTs}`);

  if (walletsWithNFTs > 0) {
    console.log('\nWallets containing NFTs:');
    results
      .filter(r => r.nftCount > 0)
      .forEach(r => {
        console.log(`  Wallet ${r.index}: ${r.nftCount} NFT(s) - Token IDs: ${r.nftIds.join(', ')}`);
      });
  }

  return results;
}

// Run the query
queryAllWallets().catch(console.error);