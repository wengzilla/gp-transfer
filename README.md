GP Contract:

Sending to NFT Escrow (terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt)

{
"send_nft": {
"msg": "eyJkZXBvc2l0X25mdCI6eyJ0b2tlbl9pZCI6IjE1ODE0NTU0OTUyMzU3OTQ3MTU0MzEzMzAwNDEyMzQ2Mjk2MTA3In19",
"contract": "terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt",
"token_id": "15814554952357947154313300412346296107"
}
}

msg is base64 encoded: {"deposit_nft":{"token_id":"15814554952357947154313300412346296107"}}

https://api.illiquidly.io:8444/migrator/migrate/:user_address/:terral_nft_contract/:token_id

https://columbus-lcd.terra.dev/terra/wasm/v1beta1/contracts/terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt/store?query_msg=eyJ1c2VyX3Rva2VucyI6eyJ1c2VyIjoidGVycmExdXAwY3J3dmxhbmpzbG5jOXB3MmV4d2FmZTB4dHF1aGcyM2VtbnIiLCJsaW1pdCI6MzB9fQ%3D%3D

Query NFT escrow contract (terra1vryc225l0vmvpfhz707cu6wgmt3uuktsgpq3qt) for tokens migrated: {"user_tokens":{"user":"terra1up0crwvlanjslnc9pw2exwafe0xtquhg23emnr","limit":30}}

Get messages: https://api.illiquidly.io:8444/migrator/migrate/terra1up0crwvlanjslnc9pw2exwafe0xtquhg23emnr/terra103z9cnqm8psy0nyxqtugg6m7xnwvlkqdzm4s4k/219241883860447354290498467473156663975
