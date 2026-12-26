/**
 * TTS 服务商路由：按 apiConfig.ttsProvider 把语音合成分发到 MiniMax 或鱼声 Fish Audio。
 *
 * 聊天语音条（Chat）、约会（DateSession）直接用这里的 synthesizeSpeech(Detailed)，
 * 不必关心底层是哪家。CallApp 因为要做分句流式 + 缓存键对齐，单独在自己内部分支。
 */
import { CharacterProfile, APIConfig } from '../types';
import {
  synthesizeSpeechDetailed as minimaxSynthesizeDetailed,
  type TtsResult,
} from './minimaxTts';
import { synthesizeSpeechFishDetailed, resolveFishAudioApiKey } from './fishAudioTts';
import { resolveTtsProvider } from './ttsProvider';
import { resolveMiniMaxApiKey } from './minimaxApiKey';

export type { TtsResult };

type SynthOptions = { languageBoost?: string; groupId?: string; emotion?: string };

/** 粤语并非所有模型都支持；在发起计费请求前给出明确错误（本地无 ElevenLabs，只查鱼声）。 */
export const assertTtsLanguageSupported = (
  char: CharacterProfile,
  apiConfig: APIConfig,
  languageBoost?: string,
): void => {
  if ((languageBoost || '').trim().toLowerCase() !== 'yue') return;
  const provider = resolveTtsProvider(apiConfig);
  const fishModel = (char.voiceProfile?.fishModel || apiConfig.fishAudioModel || 's2.1-pro').trim().toLowerCase();
  if (provider === 'fishaudio' && fishModel === 's1') {
    throw new Error('鱼声粤语需要 S2 系列，请先在「设置 → 其他 API」切换到 S2.1 Pro 或 S2 Pro');
  }
};

export async function synthesizeSpeechDetailed(
  text: string,
  char: CharacterProfile,
  apiConfig: APIConfig,
  options?: SynthOptions,
): Promise<TtsResult> {
  assertTtsLanguageSupported(char, apiConfig, options?.languageBoost);
  if (resolveTtsProvider(apiConfig) === 'fishaudio') {
    return synthesizeSpeechFishDetailed(text, char, apiConfig, options);
  }
  return minimaxSynthesizeDetailed(text, char, apiConfig, options);
}

export async function synthesizeSpeech(
  text: string,
  char: CharacterProfile,
  apiConfig: APIConfig,
  options?: SynthOptions,
): Promise<string> {
  const { url } = await synthesizeSpeechDetailed(text, char, apiConfig, options);
  return url;
}

/**
 * 当前 TTS 服务商下，这个角色是否已配好可用音色。
 * 鱼声看 fishReferenceId；MiniMax 看 voiceId / timberWeights。
 * 各处「要不要显示语音按钮 / 要不要触发自动 TTS」的判断统一用它，避免漏掉鱼声分支。
 */
export const characterHasVoice = (char: CharacterProfile, apiConfig: APIConfig): boolean => {
  const vp = char.voiceProfile;
  if (resolveTtsProvider(apiConfig) === 'fishaudio') {
    return !!vp?.fishReferenceId;
  }
  return !!(vp?.voiceId || (vp?.timberWeights && vp.timberWeights.length > 0));
};

/** 当前服务商 + 角色配置下是否真的能发起合成（有音色且有 API key）。 */
export const canSynthesizeSpeech = (char: CharacterProfile, apiConfig: APIConfig): boolean => {
  if (!characterHasVoice(char, apiConfig)) return false;
  const provider = resolveTtsProvider(apiConfig);
  if (provider === 'fishaudio') return !!resolveFishAudioApiKey(apiConfig);
  return !!resolveMiniMaxApiKey(apiConfig);
};

/** 服务商是否保留原始语音标签（MiniMax 之外的原始标记需要按厂商规范处理）。 */
export const providerUsesRawVoiceMarkup = (apiConfig: APIConfig): boolean =>
  resolveTtsProvider(apiConfig) !== 'minimax';
