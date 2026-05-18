import readline from 'node:readline';
import { EtherfuseClient } from './src/lib/anchors/etherfuse/index.ts';

// ============================================================================
// FLUXO BRL/PIX: Fiat BRL → Crypto TESOURO via PIX payment rail
// ============================================================================

const ETHERFUSE_API_KEY = process.env.ETHERFUSE_API_AUTH_HEADER || process.env.ETHERFUSE_API_KEY;
// Força uso do ambiente de teste/sandbox (testnet). Override por env ainda é possível
// removendo a constante abaixo se quiser usar produção.
const ETHERFUSE_BASE_URL = 'https://api.sand.etherfuse.com';

console.log('[Config] Forçando Etherfuse testnet:', ETHERFUSE_BASE_URL);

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
const SOURCE_AMOUNT = process.argv[4] || '500'; // em BRL

// Target asset: TESOURO (Brazilian treasury tokens on Stellar)
const TARGET_ASSET = 'TESOURO:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4';

function waitForEnter() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise<void>((resolve) => {
    rl.question('', () => {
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
  // STEP 1: Create customer (Brazil-based)
  console.log('=== STEP 1: Criar customer (Brazil) ===');
  const customer = await client.createCustomer({
    publicKey: PUBLIC_KEY,
    email: EMAIL,
    country: 'BR', // Brasil = BRL/PIX
  });
  console.log('customer:', customer);

  // STEP 2: Gerar URL de onboarding hospedado
  console.log('\n=== STEP 2: Gerar URL de onboarding hospedado ===');
  const onboardingUrl = await client.getKycUrl(
    customer.id,
    PUBLIC_KEY,
    customer.bankAccountId
  );

  console.log(`Hosted onboarding URL: ${onboardingUrl}`);

  console.log('\n=== STEP 2.0: Enviando KYC básico ===');

  await client.submitKycIdentity(customer.id, {
    pubkey: PUBLIC_KEY,
    identity: {
      id: PUBLIC_KEY,
      name: {
        givenName: 'Guilherme',
        familyName: 'Ortiz',
      },
      dateOfBirth: '1988-01-01',
      address: {
        street: 'Rua Teste',
        city: 'São Paulo',
        region: 'SP',
        postalCode: '01000-000',
        country: 'BR',
      },
      idNumbers: [
        {
          type: 'CPF',
          value: '12345678900',
        },
      ],
    },
  });

  console.log('✓ KYC básico enviado');

  console.log(
    '➜ Abra a URL acima, complete TODO o onboarding e pressione ENTER aqui...'
  );

  await waitForEnter();

  console.log('\n=== STEP 2.1: Aceitando agreements automaticamente ===');

  await client.acceptAgreements(onboardingUrl);

  console.log('✓ Agreements aceitos');

  // STEP 3: Validate PIX account was registered
  console.log('\n=== STEP 3: Validar contas PIX registradas ===');
  const fiatAccounts = await waitForFiatAccounts(customer.id);
  console.log('fiatAccounts:', fiatAccounts);

  if (fiatAccounts.length === 0) {
    throw new Error(
      'Nenhuma conta PIX foi registrada. Você completou o onboarding e registrou uma chave PIX? Tente novamente.',
    );
  }

  const bankAccountId = fiatAccounts[0].id;
  console.log(`✓ Conta PIX encontrada: ${bankAccountId}`);

  // STEP 4: Request quote BRL → TESOURO
  console.log('\n=== STEP 4: Solicitar quote BRL → TESOURO ===');
  const quote = await client.getQuote({
    fromCurrency: 'BRL', // Brazilian Real
    toCurrency: TARGET_ASSET, // TESOURO on Stellar
    fromAmount: SOURCE_AMOUNT,
    customerId: customer.id,
    stellarAddress: PUBLIC_KEY,
  });
  console.log(`Quote válido por: ${quote.expiresAt}`);
  console.log(`Taxa: ${quote.fee} BRL`);
  console.log(`Você receberá: ${quote.toAmount} TESOURO`);
  console.log('quote:', quote);

  // STEP 5: Create on-ramp order (BRL → TESOURO via PIX)
  console.log('\n=== STEP 5: Criar ordem onramp (BRL → TESOURO) ===');
  const onRamp = await client.createOnRamp({
    customerId: customer.id,
    quoteId: quote.id,
    stellarAddress: PUBLIC_KEY,
    fromCurrency: 'BRL',
    toCurrency: TARGET_ASSET,
    amount: quote.fromAmount,
    bankAccountId,
  });
  console.log('✓ Ordem criada com sucesso!');
  console.log('\nInstruções de pagamento (PIX):', onRamp.paymentInstructions);
  console.log('\nResposta completa:', onRamp);
}

main().catch((error) => {
  console.error('Erro final:', error);
  process.exit(1);
});
