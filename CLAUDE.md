# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a Terra blockchain project for managing Galactic Punks NFTs and related operations on the Terra (Phoenix-1) network. The codebase uses Terra.js SDK for blockchain interactions.

## Commands

### Install Dependencies
```bash
npm install
```

### Run Scripts
```bash
# Execute TypeScript files directly with ts-node or compile first
npx ts-node script.ts
npx ts-node claim-multiple-wallets.ts
npx ts-node consolidate-gp-nfts.ts
npx ts-node query-gp-nfts.ts
```

## Architecture

### Core Dependencies
- **@terra-money/terra.js**: Terra blockchain SDK for interacting with smart contracts, executing transactions, and querying blockchain state
- **axios**: HTTP client for API calls

### Key Components

1. **LCD Client Configuration**: All scripts connect to Terra's Phoenix-1 mainnet via public LCD endpoints (primarily `https://terra-rest.publicnode.com`)

2. **Contract Addresses**:
   - Galactic Punks NFT: `terra16ds898j530kn4nnlc7xlj6hcxzqpcxxk4mj8gkcl3vswksu6s3zszs8kp2`
   - NFT Escrow: `terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt`
   - Claim Contract: `terra1gva55py8t605gjp3t4hc84jru2a8v36umf744mvxnl0xn0fk9ttsff4hf2`

3. **Transaction Pattern**: All scripts follow a similar pattern:
   - Create wallet from mnemonic
   - Construct execute message for smart contract
   - Create MsgExecuteContract
   - Sign and broadcast transaction with appropriate fees
   - Handle results and errors

### Script Functions

- **script.ts**: Queries and unstakes NFTs from a staking contract
- **claim-multiple-wallets.ts**: Batch claims rewards for multiple wallets sequentially with rate limiting
- **consolidate-gp-nfts.ts**: Transfers all Galactic Punks NFTs from multiple source wallets to a single destination wallet
- **query-gp-nfts.ts**: Queries and reports NFT ownership across multiple wallets

### Security Requirements

**CRITICAL**: NO MNEMONICS OR PRIVATE KEYS should EVER be committed to git!
- All sensitive credentials MUST be stored in `.env` file (which is gitignored)
- All scripts MUST use environment variables for mnemonics
- Never hardcode mnemonics, even as examples or placeholders
- The repository must maintain a clean git history with zero exposed credentials

### Important Notes

- All scripts load wallet mnemonics from environment variables only
- Transaction fees are hardcoded and may need adjustment based on network conditions
- Rate limiting delays (1.5-2 seconds) are implemented between transactions to avoid API limits
- Error handling includes checking for failed transactions via result codes

## TODO

- **Migration Pending (2026-02-07)**: Need to migrate remaining Galactic Punks NFTs that are currently in the unstaking process. Once unstaking is complete, run the migration scripts to consolidate these NFTs.