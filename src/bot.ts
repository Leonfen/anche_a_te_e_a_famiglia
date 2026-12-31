import { Client, LocalAuth, Message } from 'whatsapp-web.js';
import * as qrcode from 'qrcode-terminal';
import * as dotenv from 'dotenv';
import { Ollama } from 'ollama';

dotenv.config();

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

const ollama = new Ollama({
    host: process.env.OLLAMA_HOST || 'http://localhost:11434'
});

// Rende i confronti indipendenti da maiuscole, accenti e tipo di apostrofo
const normalizza = (testo: string): string =>
    testo
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/’/g, "'")
        .toLowerCase();

const keywordsAuguri: string[] = [
    // --- Generici e Affettuosi ---
    'auguri', 'auguroni', 'augurissimi', 'tanti auguri', 'tantissimi auguri',
    'buone feste', 'buonissime feste', 'serene feste', 'felici feste',
    'auguri a te e famiglia', 'auguri a tutti', 'un mondo di auguri',

    // --- Natale (Vigilia e Giorno di Natale) ---
    'buon natale', 'felice natale', 'santo natale', 'sereno natale',
    'buon natalin', 'merry christmas', 'merry xmas', 'xmas',
    'buona vigilia', 'vigilia di natale', 'notte di natale',
    'nascita di gesù', 'buon natalino', 'auguri natalizi',

    // --- Capodanno e Fine Anno ---
    'buon anno', 'felice anno nuovo', 'buon 2027', 'felice 2027',
    'benvenuto 2027', 'buon capodanno', 'capodanno 2027',
    'buon fine anno', 'buona fine e buon principio', 'buon principio',
    'prospero anno nuovo', 'buon san silvestro', 'notte di capodanno',
    'ultimo dell\'anno', 'buon anno a tutti', 'felice anno venturo',
    'happy new year', 'buon anno solare', 'cenone', 'veglione',

    // --- Varianti Dialettali e Internazionali Comuni ---
    'bon nadal', 'buon natale a tutti', 'joyeux noël', 'feliz navidad',
    'frohe weihnachten', 'happy holidays', 'auguri di cuore',
].map(normalizza);

// Chat da ignorare: confronto per parola intera sul nome della chat
const escludedChat: string[] = [
    // Genitori
    'mamma', 'mammina', 'mami', 'mà', 'madre',
    'papà', 'papino', 'papi', 'babbo', 'pà', 'padre', 'genitori',

    // Nonni e bisnonni
    'nonna', 'nonnina', 'nonno', 'nonnino', 'nonni', 'bisnonna', 'bisnonno',

    // Zii
    'zia', 'zietta', 'zio', 'zietto', 'zii', 'zì',

    // Fratelli e cugini
    'sorella', 'sorellina', 'sorellona', 'sis',
    'fratello', 'fratellino', 'fratellone', 'fra mio', 'bro',
    'cugina', 'cugino', 'cuginetta', 'cuginetto', 'cugini',

    // Altri parenti
    'nipote', 'nipotina', 'nipotino',
    'cognata', 'cognato', 'suocera', 'suocero', 'suoceri',
    'madrina', 'padrino', 'comare', 'compare',

    // Gruppi
    'famiglia', 'family', 'parenti', 'casa', "med"
];

const regexEscluse: RegExp[] = escludedChat.map(
    parola => new RegExp(`(?<!\\p{L})${normalizza(parola)}(?!\\p{L})`, 'u')
);

const ollamaModel = (process.env.OLLAMA_MODEL || 'llama3.2').toLowerCase();
const ollamaEnabled = process.env.OLLAMA_ENABLED?.toLowerCase() === 'true';

// Funzione per verificare se il modello esiste
async function checkAndPullModel(): Promise<boolean> {
    if (!ollamaEnabled) {
        return false;
    }

    try {
        console.log(`🔍 Verifico disponibilità modello: ${ollamaModel}...`);

        const models = await ollama.list();
        const modelExists = models.models.some(
            m => m.name.toLowerCase().includes(ollamaModel)
        );

        if (modelExists) {
            console.log(`✅ Modello ${ollamaModel} già disponibile!`);
            return true;
        }

        console.log(`📥 Modello ${ollamaModel} non trovato. Avvio download...`);
        console.log(`⏳ Questo potrebbe richiedere alcuni minuti...`);

        // stream: false, così si attende la fine del download
        await ollama.pull({
            model: ollamaModel,
            stream: false
        });

        console.log(`✅ Modello ${ollamaModel} scaricato con successo!`);
        return true;

    } catch (error) {
        console.error(`❌ Errore nella verifica/download del modello:`, error);
        console.error(`💡 Assicurati che Ollama sia in esecuzione su ${process.env.OLLAMA_HOST || 'http://localhost:11434'}`);
        return false;
    }
}

// Restituisce true se Ollama riconosce degli auguri
async function contieneAuguriOllama(userMessage: string): Promise<boolean> {
    try {
        const response = await ollama.chat({
            model: ollamaModel,
            messages: [
                {
                    role: 'system',
                    content: 'Rispondi solo "true" se il messaggio contiene auguri, "false" altrimenti.'
                },
                {
                    role: 'user',
                    content: userMessage
                }
            ],
            stream: false
        });

        console.log(`   Risposta: "${response.message.content}"`);
        return normalizza(response.message.content).includes('true');
    } catch (error) {
        console.error('❌ Errore Ollama:', error);
        return false;
    }
}

// Variabile globale per sapere se Ollama è disponibile
let ollamaReady = false;

// Inizializza Ollama prima di avviare WhatsApp
async function initializeBot() {
    console.log('🚀 Avvio bot...');

    if (ollamaEnabled) {
        ollamaReady = await checkAndPullModel();
        if (!ollamaReady) {
            console.warn('⚠️  Ollama non disponibile. Il bot userà solo le parole chiave.');
        }
    } else {
        console.log('ℹ️  Ollama disabilitato. Il bot userà solo le parole chiave.');
    }

    client.initialize();
}

client.on('qr', (qr: string) => {
    console.log('Scansiona questo QR code con WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log('✅ Bot WhatsApp pronto e attivo!');
    console.log(`🤖 Ollama: ${ollamaReady ? 'Pronto' : 'Non disponibile'}`);
    if (ollamaReady) {
        console.log(`🤖 Modello: ${ollamaModel}`);
    }
});

client.on('authenticated', () => {
    console.log('✅ Autenticazione WhatsApp riuscita!');
});

client.on('message', async (msg: Message) => {
    try {
        const chat = await msg.getChat();
        const chatName = normalizza(chat.name || '');
        const text = normalizza(msg.body);

        if (regexEscluse.some(regex => regex.test(chatName))) {
            console.log(`⏭️  Ignorato: "${chat.name}" è una chat esclusa`);
            return;
        }

        let contieneAuguri = keywordsAuguri.some(keyword => text.includes(keyword));
        
        console.log(`📩 Messaggio ricevuto da: ${chat.name || 'Sconosciuto'}, con testo: ${text}`);
        if (!contieneAuguri && ollamaReady) {
            console.log(`🤖 Messaggio da: ${chat.name || 'Sconosciuto'}`);
            console.log(`   Testo: "${msg.body}"`);
            contieneAuguri = await contieneAuguriOllama(msg.body);
        }

        if (contieneAuguri) {
            console.log(`🎄 Auguri da: ${chat.name || 'Sconosciuto'}`);
            await msg.reply('Auguri anche a te e a famiglia! <3');
            console.log('✅ Risposta auguri inviata!');
        }
    } catch (error) {
        console.error('❌ Errore nella gestione del messaggio:', error);
    }
});

client.on('disconnected', (reason: string) => {
    console.log('❌ Client disconnesso:', reason);
});

// Avvia tutto
initializeBot();