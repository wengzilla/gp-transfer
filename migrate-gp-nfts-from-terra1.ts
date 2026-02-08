import { LCDClient, Coins, MnemonicKey, Wallet, MsgExecuteContract } from '@terra-money/terra.js';
import { mainModule } from 'process';
import axios from 'axios';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

interface GpTokensResponse {
  tokens: Array<string>;
}

class TransferManager {
  classicLcd: LCDClient;
  mainnetLcd: LCDClient;
  classicWallet: Wallet;
  mainnetWallet: Wallet;

  GP_CONTRACT = 'terra103z9cnqm8psy0nyxqtugg6m7xnwvlkqdzm4s4k';
  ESCROW_CONTRACT = 'terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt';
  MINTER_CONTRACT = 'terra1kfm48xrg00r3amen5v2uny4fayhr3m0d6p7f925y8d0t38562vhqkfn4rv';

  constructor(mnemonic: string) {
    this.classicLcd = new LCDClient({
      URL: 'https://columbus-lcd.terra.dev/',
      chainID: 'columbus-5',
    });

    this.mainnetLcd = new LCDClient({
      URL: 'https://phoenix-lcd.terra.dev',
      chainID: 'phoenix-1',
    });

    const mk = new MnemonicKey({
      mnemonic: mnemonic,
    });

    this.classicWallet = this.classicLcd.wallet(mk);
    this.mainnetWallet = this.mainnetLcd.wallet(mk);
  }

  async getNftIds() {
    let response: GpTokensResponse = await this.classicLcd.wasm.contractQuery(this.GP_CONTRACT, {
      tokens: {
        owner: this.classicWallet.key.accAddress,
      },
    });
    return response.tokens;
  }

  async sendToEscrow() {
    let nftIds = await this.getNftIds();
    for (let nftId of nftIds) {
      let msg = new MsgExecuteContract(this.classicWallet.key.accAddress, this.GP_CONTRACT, {
        send_nft: {
          msg: this.encodeMsg(JSON.stringify({ deposit_nft: { token_id: nftId } })),
          contract: this.ESCROW_CONTRACT,
          token_id: nftId,
        },
      });
      console.log(msg);
      await this.execute(this.classicWallet, this.classicLcd, msg);
    }
  }

  encodeMsg(data: string) {
    let buff = Buffer.from(data);
    return buff.toString('base64');
  }

  async execute(wallet: Wallet, lcd: LCDClient, msg: MsgExecuteContract) {
    const tx = await wallet.createAndSignTx({ msgs: [msg] });
    const result = await lcd.tx.broadcast(tx);
    console.log(result.txhash);
  }

  async getMintMsg(nftId: string) {
    let url = `https://api.illiquidly.io:8444/migrator/migrate/${this.mainnetWallet.key.accAddress}/${this.GP_CONTRACT}/${nftId}`;
    let response = await axios.get(url);
    await this.mintNft(response.data);
  }

  async mintNft(mintMsg: Object) {
    let msg = new MsgExecuteContract(
      this.classicWallet.key.accAddress,
      this.MINTER_CONTRACT,
      {
        mint: mintMsg,
      },
      new Coins({ uluna: '3600000' })
    );
    await this.execute(this.mainnetWallet, this.mainnetLcd, msg);
  }
}

async function main() {
  // Use MIGRATION_MNEMONIC from .env or provide a placeholder
  const mnemonic = process.env.MIGRATION_MNEMONIC || 'REPLACE_WITH_YOUR_MNEMONIC';

  if (mnemonic === 'REPLACE_WITH_YOUR_MNEMONIC') {
    console.error('Please set MIGRATION_MNEMONIC in .env file');
    process.exit(1);
  }

  let tm = new TransferManager(mnemonic);
  // let response = await tm.sendToEscrow();
  await tm.getMintMsg('10119435069441631327005260418325090468');
  // console.log(response);
}

main();
