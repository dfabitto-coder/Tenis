export interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
  botUsername?: string;
  lastTestSentAt?: string;
}

export const DEFAULT_TELEGRAM_CONFIG: TelegramConfig = {
  enabled: true,
  botToken: '8736180052:AAGqIjWCs2stWwZK3BO__Xv3wrOUZwLsbgI',
  chatId: '5768108940',
  botUsername: 'Pre_diction_bot',
};

const STORAGE_KEY = 'acepredict_telegram_config_v1';

export function loadTelegramConfig(): TelegramConfig {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          enabled: parsed.enabled !== false,
          botToken: (parsed.botToken || DEFAULT_TELEGRAM_CONFIG.botToken).trim(),
          chatId: (parsed.chatId || DEFAULT_TELEGRAM_CONFIG.chatId).trim(),
          botUsername: parsed.botUsername || DEFAULT_TELEGRAM_CONFIG.botUsername,
          lastTestSentAt: parsed.lastTestSentAt,
        };
      }
    } catch {}
  }
  return { ...DEFAULT_TELEGRAM_CONFIG };
}

export function saveTelegramConfig(config: TelegramConfig): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {}
  }
}

export interface TelegramApostarPick {
  playerName: string;
  opponentName: string;
  tournament: string;
  matchTime?: string;
  bookmaker: string;
  odd: number;
  appProb: number;
  edge: number;
  kellyUnits: number;
  kellyPercent?: number;
  riskMode?: string;
}

export function formatTelegramApostarMessage(
  pick: TelegramApostarPick,
  options?: { isTest?: boolean }
): string {
  const isTest = options?.isTest === true;
  const header = isTest
    ? `🔔 <b>PRUEBA DE ALERTA: 🟢 APOSTAR</b>\n<i>Tenis • Conexión Exitosa</i>\n`
    : `🟢 <b>OPORTUNIDAD DETECTADA: APOSTAR</b>\n<i>Tenis • Alerta Automática</i>\n`;

  const mode = pick.riskMode || 'Value Puro';
  const matchTimeDisplay = pick.matchTime || 'Hoy • Próximamente (Tu hora local)';

  return `${header}
🎾 <b>Partido:</b> ${pick.playerName} vs ${pick.opponentName}
🏆 <b>Torneo:</b> ${pick.tournament || 'ATP / WTA Tour'}
🕒 <b>Hora:</b> ${matchTimeDisplay}
🛡️ <b>Perfil de Riesgo:</b> ${mode}

━━━━━━━━━━━━━━━━━━━━━
🎯 <b>Selección:</b> <b>${pick.playerName}</b>
📈 <b>Cuota:</b> @<b>${pick.odd.toFixed(2)}</b> (en <b>${pick.bookmaker || 'Pinnacle'}</b>)
📊 <b>Prob. Modelo Estadístico:</b> <b>${pick.appProb.toFixed(1)}%</b>
⚡ <b>Ventaja (Edge):</b> <b>+${pick.edge.toFixed(1)}%</b>
💰 <b>Stake 1/4 Kelly:</b> <b>+${pick.kellyUnits.toFixed(1)} u.</b> ${pick.kellyPercent ? `(${pick.kellyPercent.toFixed(1)}% de banca)` : ''}
━━━━━━━━━━━━━━━━━━━━━

⏰ <i>Recibido al instante en tu Telegram con sonido prioritario.</i>`;
}

/**
 * Sends a message using Telegram Bot API
 */
export async function sendTelegramMessage(params: {
  botToken?: string;
  chatId?: string;
  text: string;
  parseMode?: 'HTML' | 'MarkdownV2' | 'Markdown';
}): Promise<{ success: boolean; messageId?: number; error?: string }> {
  const token = (params.botToken || DEFAULT_TELEGRAM_CONFIG.botToken).trim();
  const chat = (params.chatId || DEFAULT_TELEGRAM_CONFIG.chatId).trim();

  if (!token || !chat) {
    return { success: false, error: 'Falta configurar el Token del bot o el Chat ID.' };
  }

  const cleanToken = token.replace(/^https:\/\/api\.telegram\.org\/bot/, '').replace(/\/.*$/, '').trim();
  const url = `https://api.telegram.org/bot${cleanToken}/sendMessage`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text: params.text,
        parse_mode: params.parseMode || 'HTML',
        disable_web_page_preview: true,
      }),
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok && data.ok) {
      return { success: true, messageId: data.result?.message_id };
    }

    return {
      success: false,
      error: data.description || `Error de Telegram (HTTP ${res.status})`,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error de conexión con la API de Telegram.',
    };
  }
}

/**
 * Sends an authentic test 🟢 APOSTAR alert directly to Telegram
 */
export async function sendTelegramTestAlert(config?: TelegramConfig): Promise<{
  success: boolean;
  messageId?: number;
  error?: string;
}> {
  const activeCfg = config || loadTelegramConfig();
  const sampleDate = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const sampleLocalTime = sampleDate.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const testPick: TelegramApostarPick = {
    playerName: 'Carlos Alcaraz',
    opponentName: 'Daniil Medvedev',
    tournament: 'ATP Masters 1000',
    matchTime: `Hoy • ${sampleLocalTime} (Tu hora local) • En 2 horas`,
    bookmaker: 'Pinnacle',
    odd: 1.85,
    appProb: 61.2,
    edge: 7.1,
    kellyUnits: 2.3,
    kellyPercent: 2.3,
    riskMode: '⚡ Value Puro',
  };

  const messageText = formatTelegramApostarMessage(testPick, { isTest: true });
  const result = await sendTelegramMessage({
    botToken: activeCfg.botToken,
    chatId: activeCfg.chatId,
    text: messageText,
    parseMode: 'HTML',
  });

  if (result.success) {
    saveTelegramConfig({
      ...activeCfg,
      lastTestSentAt: new Date().toISOString(),
    });
  }

  return result;
}
