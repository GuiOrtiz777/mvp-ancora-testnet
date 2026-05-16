import readline from 'node:readline';
import { EtherfuseClient } from './src/lib/anchors/etherfuse/index.ts';

const ETHERFUSE_API_KEY = process.env.ETHERFUSE_API_AUTH_HEADER || process.env.ETHERFUSE_API_KEY;
const ETHERFUSE_BASE_URL = process.env.ETHERFUSE_BASE_URL || 'https://api.sand.etherfuse.com';

if (!ETHERFUSE_API_KEY) {
  throw new Error('Defina ETHERFUSE_API_AUTH_HEADER ou ETHERFUSE_API_KEY com o valor api_sand:<env>:<orgId>:<apiKey>');
}

const client = new EtherfuseClient({
  apiKey: ETHERFUSE_API_KEY,
  baseUrl: ETHERFUSE_BASE_URL,
  defaultBlockchain: 'stellar',
});

const PUBLIC_KEY = process.argv[2] || 'GD2DFYVOSO3K77CDU5VBYPZQRES5WSLT5HJHNRJNAPTDYQVIQ36YUG4T';
const EMAIL = process.argv[3] || 'user@example.com';
const SOURCE_AMOUNT = process.argv[4] || '500';

const TARGET_ASSET = 'TESOURO:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4';

function promptEnter(message: string) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise<void>((resolve) => {
    rl.question(message, () => {
      rl.close();
      resolve();
    });
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFiatAccounts(customerId: string) {
  const maxRetries = 5;
  const delayMs = 2000;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const fiatAccounts = await client.getFiatAccounts(customerId);
    if (fiatAccounts.length > 0) {
      return fiatAccounts;
    }

    if (attempt < maxRetries) {
      console.log(`Nenhuma conta encontrada. Tentativa ${attempt}/${maxRetries}. Aguardando ${delayMs / 1000} segundos...`);
      await sleep(delayMs);
    }
  }

  return [];
}

async function main() {
  console.log('Criando customer (onboarding hospedado)...');
  const customer = await client.createCustomer({
    publicKey: PUBLIC_KEY,
    email: EMAIL,
    country: 'BR',
  });
  console.log('customer:', customer);

  console.log('\nGerando URL de onboarding hospedado para o usuário escolher PIX...');
  const kycUrl = await client.getKycUrl(customer.id, PUBLIC_KEY, customer.bankAccountId);
  console.log('Hosted onboarding URL:', kycUrl);
  console.log('Abra esse URL em um navegador para completar o onboarding e escolher banco PIX.');

  await promptEnter('Depois de completar o onboarding, pressione ENTER para continuar... ');

  console.log('\nVerificando contas PIX / bancárias registradas...');
  const fiatAccounts = await waitForFiatAccounts(customer.id);
  console.log('fiatAccounts:', fiatAccounts);

  if (fiatAccounts.length === 0) {
    throw new Error('Nenhuma conta PIX/bancária foi registrada. Complete o onboarding no URL exibido e aguarde alguns segundos antes de tentar novamente.');
  }

  const bankAccountId = fiatAccounts[0].id;

  console.log('\nGerando quote BRL → TESOURO...');
  const quote = await client.getQuote({
    fromCurrency: 'BRL',
    toCurrency: TARGET_ASSET,
    fromAmount: SOURCE_AMOUNT,
    customerId: customer.id,
    stellarAddress: PUBLIC_KEY,
  });
  console.log('quote:', quote);

  console.log('\nCriando onramp BRL → TESOURO...');
  const onRamp = await client.createOnRamp({
    customerId: customer.id,
    quoteId: quote.id,
    stellarAddress: PUBLIC_KEY,
    fromCurrency: 'BRL',
    toCurrency: TARGET_ASSET,
    amount: quote.fromAmount,
    bankAccountId,
  });
  console.log('onRamp:', onRamp);
}

main().catch((error) => {
  console.error('Erro final:', error);
  process.exit(1);
});
