import React, { useState, useEffect } from 'react';
import { useOS } from '../context/OSContext';
import { processImage } from '../utils/file';
import {
    getCharFaceReference,
    saveCharFaceReference,
    saveCharFaceReferenceUrl,
    deleteCharFaceReference,
    getUserFaceReference,
    saveUserFaceReference,
    saveUserFaceReferenceUrl,
    deleteUserFaceReference,
    getImageGenConfig,
    setImageGenEnabled,
    setImageGenCharEnabled,
    setStrictFaceLock,
    setDirectorEnhanced,
    isCharImageGenEnabled,
    saveLockFaceSettings,
    setImageGenApiConfig,
    savePresetSlot,
} from '../utils/imageGenConfig';
import type { FaceReference, ImageGenConfig, ImagePresetSlot, ImagePresetSlotValue } from '../utils/imageGenConfig';
import { CaretLeft, Check } from '@phosphor-icons/react';

const ImageGenSettingsApp: React.FC = () => {
 const { closeApp, activeCharacterId, characters } = useOS();
 const [viewingCharId, setViewingCharId] = useState<string | null>(activeCharacterId);

 const [enabled, setEnabled] = useState(false);
 const [strictFaceLock, setStrictState] = useState(false);
 const [directorEnhanced, setDirectorState] = useState(true);
 // 4 槽位预设（自动匹配，无需手动选）
 const [presetSlots, setPresetSlots] = useState<Record<ImagePresetSlot, ImagePresetSlotValue>>({
     object: { positive: '', negative: '' },
     man: { positive: '', negative: '' },
     woman: { positive: '', negative: '' },
     duo: { positive: '', negative: '' },
 });
 const [charAppearance, setCharAppearance] = useState('');
 const [userAppearance, setUserAppearance] = useState('');
 const [baseUrl, setBaseUrl] = useState('');
 const [apiKey, setApiKey] = useState('');
 const [model, setModel] = useState('');
 const [savedTick, setSavedTick] = useState(0); // 保存成功后短暂显示提示
 const [faceRef, setFaceRef] = useState<FaceReference | null>(null);
 const [userFaceRef, setUserFaceRef] = useState<FaceReference | null>(null);
 // 参考图公网直链（手动填图床 URL，优先于本地 base64 使用）
 const [faceUrl, setFaceUrl] = useState('');
 const [userFaceUrl, setUserFaceUrl] = useState('');
 const faceInputRef = React.useRef<HTMLInputElement>(null);
 const userFaceInputRef = React.useRef<HTMLInputElement>(null);
 const char = characters.find(c => c.id === viewingCharId);

 // 跟随当前活跃角色，但你手动切换后不会被自动切回
 useEffect(() => {
     setViewingCharId(activeCharacterId);
 }, [activeCharacterId]);
 useEffect(() => {
     if (!viewingCharId) { setFaceRef(null); setFaceUrl(''); return; }
     const ref = getCharFaceReference(viewingCharId);
     setFaceRef(ref);
     setFaceUrl(ref?.url || '');
 }, [viewingCharId]);
 // 切换角色 / 首次进入时，把该角色的存档读出来填进表单
 useEffect(() => {
     const config = getImageGenConfig();
     setEnabled(config.enabled);
     setStrictState(!!config.strictFaceLock);
     setDirectorState(config.directorEnhanced !== false);
     setPresetSlots({
         object: config.presetSlots?.object || { positive: '', negative: '' },
         man: config.presetSlots?.man || { positive: '', negative: '' },
         woman: config.presetSlots?.woman || { positive: '', negative: '' },
         duo: config.presetSlots?.duo || { positive: '', negative: '' },
     });
     setUserAppearance(config.userAppearance);
     setCharAppearance(viewingCharId ? config.charAppearance[viewingCharId] || '' : '');
     const userRef = getUserFaceReference();
     setUserFaceRef(userRef);
     setUserFaceUrl(userRef?.url || '');
     setBaseUrl(config.apiConfig.baseUrl);
     setApiKey(config.apiConfig.apiKey);
     setModel(config.apiConfig.model);
 }, [viewingCharId]);

 const handleToggleEnabled = () => {
     const next = !enabled;
     setEnabled(next);
     setImageGenEnabled(next);
 };
 // 每位角色自己的拍照开关（未记录 = 开，兼容老数据）
 const charOn = viewingCharId ? isCharImageGenEnabled(viewingCharId) : false;
 const handleToggleCharEnabled = () => {
     if (!viewingCharId) return;
     setImageGenCharEnabled(viewingCharId, !charOn);
 };
 const handleToggleStrictFaceLock = () => {
     const next = !strictFaceLock;
     setStrictState(next);
     setStrictFaceLock(next);
 };
 const handleToggleDirector = () => {
     const next = !directorEnhanced;
     setDirectorState(next);
     setDirectorEnhanced(next);
 };
 const handleFaceReferenceChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
     const file = e.target.files?.[0];
     if (!file || !viewingCharId) return;
     try {
         const dataUrl = await processImage(file, { maxWidth: 768, quality: 0.72, forceJpeg: true });
         saveCharFaceReference(viewingCharId, dataUrl);
         setFaceRef(getCharFaceReference(viewingCharId));
     } catch (err: any) {
         console.error('[faceReference] upload failed', err);
         alert(err?.message || '参考图处理失败');
     } finally {
         if (e.target) e.target.value = '';
     }
 };
 const handleDeleteFaceReference = () => {
     if (!viewingCharId) return;
     deleteCharFaceReference(viewingCharId);
     setFaceRef(null);
     setFaceUrl('');
 };
 const handleSaveFaceUrl = () => {
     if (!viewingCharId) return;
     const url = faceUrl.trim();
     if (!url) { alert('请先粘贴参考图的公网直链'); return; }
     saveCharFaceReferenceUrl(viewingCharId, url);
     setFaceRef(getCharFaceReference(viewingCharId));
     setSavedTick(t => t + 1);
 };
 const handleUserFaceChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
     const file = e.target.files?.[0];
     if (!file) return;
     try {
         const dataUrl = await processImage(file, { maxWidth: 768, quality: 0.72, forceJpeg: true });
         saveUserFaceReference(dataUrl);
         setUserFaceRef(getUserFaceReference());
     } catch (err: any) {
         console.error('[userFaceReference] upload failed', err);
         alert(err?.message || '参考图处理失败');
     } finally {
         if (e.target) e.target.value = '';
     }
 };
 const handleDeleteUserFace = () => {
     deleteUserFaceReference();
     setUserFaceRef(null);
     setUserFaceUrl('');
 };
 const handleSaveUserFaceUrl = () => {
     const url = userFaceUrl.trim();
     if (!url) { alert('请先粘贴参考图的公网直链'); return; }
     saveUserFaceReferenceUrl(url);
     setUserFaceRef(getUserFaceReference());
     setSavedTick(t => t + 1);
 };
 const handleSlotPositiveChange = (slot: ImagePresetSlot, value: string) => {
     setPresetSlots(prev => ({ ...prev, [slot]: { ...prev[slot], positive: value } }));
     savePresetSlot(slot, { positive: value });
 };
 const handleSlotNegativeChange = (slot: ImagePresetSlot, value: string) => {
     setPresetSlots(prev => ({ ...prev, [slot]: { ...prev[slot], negative: value } }));
     savePresetSlot(slot, { negative: value });
 };
 const handleSaveLockFace = () => {
 if (!viewingCharId) return;
 saveLockFaceSettings({
 charId: viewingCharId,
 charAppearance,
 userAppearance,
 });
 setSavedTick(t => t + 1);
 };

 const handleSaveApiConfig = () => {
 setImageGenApiConfig({ baseUrl, apiKey, model });
 setSavedTick(t => t + 1);
 };

 useEffect(() => {
 if (savedTick === 0) return;
 const timer = setTimeout(() => setSavedTick(0), 1800);
 return () => clearTimeout(timer);
 }, [savedTick]);

 return (
 <div className="h-full w-full bg-[#fdfbf7] flex flex-col animate-fade-in font-serif text-slate-800">
 {/* 顶栏 */}
 <div className="flex items-center px-4 py-3 shrink-0 border-b border-orange-900/5 bg-[#fdfbf7]/80 backdrop-blur-md z-10 sticky top-0">
 <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform text-slate-600">
 <CaretLeft size={24} weight="bold" />
 </button>
 <div className="flex-1 text-center">
 <h1 className="text-lg font-bold tracking-widest text-[#8b7355]">生 图 设 置</h1>
 <p className="text-[10px] text-slate-400 -mt-1">{char?.name} 的锁脸设定</p >
 </div>
 <div className="w-10" />
 </div>

 {/* 角色切换条 */}
 {characters.length > 1 && (
 <div className="flex gap-2 px-4 py-2.5 overflow-x-auto shrink-0 border-b border-orange-900/5 bg-[#fdfbf7]/60">
 {characters.map(c => {
 const active = c.id === viewingCharId;
 return (
 <button
 key={c.id}
 onClick={() => setViewingCharId(c.id)}
 className={`shrink-0 px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap ${
 active ? 'bg-[#8b7355] text-white' : 'bg-white text-[#a38c75] border border-[#e8e1d5]'
 }`}
 >
 {c.name}
 </button>
 );
 })}
 </div>
 )}

 <div className="flex-1 overflow-y-auto p-4 space-y-5 pb-24">
 {/* 总开关（全局） */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 flex items-center justify-between">
 <div>
 <p className="text-[15px] font-bold text-[#5c4d3c]">拍照功能总开关</p >
 <p className="text-[11px] text-[#b4a592] mt-0.5">关掉 = 所有角色都不能发照片（私聊和群聊一起关）</p >
 </div>
 <button
 onClick={handleToggleEnabled}
 className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${enabled ? 'bg-[#8b7355]' : 'bg-[#e8e1d5]'}`}
 >
 <span
 className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : ''}`}
 />
 </button>
 </div>

 {/* 生图导演增强（借鉴 LiToT：指称消解 + 统一调色 + 默认负面词，零额外调用） */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 flex items-center justify-between">
 <div>
 <p className="text-[15px] font-bold text-[#5c4d3c]">生图导演增强</p >
 <p className="text-[11px] text-[#b4a592] mt-0.5">开 = 自动补「我/她指谁」+ 高级感调色 + 防脏手/水印负面词（不多调模型）；关 = 只用你填的风格词</p >
 </div>
 <button
 onClick={handleToggleDirector}
 className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${directorEnhanced ? 'bg-[#8b7355]' : 'bg-[#e8e1d5]'}`}
 >
 <span
 className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${directorEnhanced ? 'translate-x-5' : ''}`}
 />
 </button>
 </div>

 {/* 严格锁脸（借鉴 LiToT：为免画成陌生人，宁可不生成） */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 flex items-center justify-between">
 <div>
 <p className="text-[15px] font-bold text-[#5c4d3c]">严格锁脸</p >
 <p className="text-[11px] text-[#b4a592] mt-0.5">开 = 参考图读不到或被拒时宁可不生成（不画成陌生人）；关 = 降级为不带参考图出图</p >
 </div>
 <button
 onClick={handleToggleStrictFaceLock}
 className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${strictFaceLock ? 'bg-[#8b7355]' : 'bg-[#e8e1d5]'}`}
 >
 <span
 className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${strictFaceLock ? 'translate-x-5' : ''}`}
 />
 </button>
 </div>

 {/* 每位角色独立开关 */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 flex items-center justify-between">
 <div>
 <p className="text-[15px] font-bold text-[#5c4d3c]">{char?.name} 的拍照开关</p >
 <p className="text-[11px] text-[#b4a592] mt-0.5">只管这一位角色：开 = ta 会自己判断时机发照片（私聊和群聊）；总开关关了则谁都不能拍</p >
 </div>
 <button
 onClick={handleToggleCharEnabled}
 disabled={!enabled || !viewingCharId}
 className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${charOn && enabled ? 'bg-[#8b7355]' : 'bg-[#e8e1d5] opacity-60'}`}
 >
 <span
 className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${charOn && enabled ? 'translate-x-5' : ''}`}
 />
 </button>
 </div>

 {/* 锁脸描述三段 */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 space-y-4">
 <p className="text-[13px] font-bold text-[#8b7355]">锁脸设定</p >

 {/* 4 槽位风格预设（自动匹配，无需手动选） */}
 <div className="space-y-3">
     <div>
         <label className="text-[12px] text-[#a38c75] mb-1 block">风格预设 · 自动匹配（不用选，生图时按画面自动套用）</label>
         <p className="text-[10px] text-[#b4a592] mb-2">每个槽位里填「要什么（正面）」和「不要什么（负面）」。填哪个就套哪个：双人画面→合照、单人男性→男性、单人女性→女性、静物风景→静物。</p>
     </div>

     {([
         { slot: 'object' as ImagePresetSlot, label: '🏺 静物 / 风景' },
         { slot: 'man' as ImagePresetSlot, label: '👨 男性（单人画面）' },
         { slot: 'woman' as ImagePresetSlot, label: '👩 女性（单人画面）' },
         { slot: 'duo' as ImagePresetSlot, label: '💞 合照（双人画面）' },
     ]).map(({ slot, label }) => (
         <div key={slot} className="border border-[#f0ebe1] rounded-lg p-3 bg-[#fdfbf7]">
             <label className="text-[12px] font-bold text-[#8b7355] mb-1 block">{label}</label>
             <textarea
                 value={presetSlots[slot].positive}
                 onChange={e => handleSlotPositiveChange(slot, e.target.value)}
                 rows={2}
                 className="w-full text-[12px] p-2 rounded-lg border border-[#e8e1d5] bg-white resize-none focus:outline-none focus:border-[#c4b5a2]"
                 placeholder="正面：日系厚涂，柔和光影，精致……"
             />
             <textarea
                 value={presetSlots[slot].negative}
                 onChange={e => handleSlotNegativeChange(slot, e.target.value)}
                 rows={1}
                 className="w-full text-[12px] p-2 rounded-lg border border-[#e8e1d5] bg-white resize-none mt-1.5 focus:outline-none focus:border-[#c4b5a2]"
                 placeholder="负面：不要崩脸、不要多余人物……（可留空）"
             />
         </div>
     ))}
 </div>
<div className="space-y-3">
  <div className="text-sm font-medium text-slate-700">角色参考图</div>

  <input
    ref={faceInputRef}
    type="file"
    accept="image/*"
    className="hidden"
    onChange={handleFaceReferenceChange}
  />

  {faceRef ? (
    <div className="space-y-3">
      <div className="w-28 h-28 rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
        < img src={faceRef.url || faceRef.dataUrl} alt="角色参考图" className="w-full h-full object-cover" />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => faceInputRef.current?.click()}
          className="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm"
        >
          替换参考图
        </button>
        <button
          type="button"
          onClick={handleDeleteFaceReference}
          className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm"
        >
          删除
        </button>
      </div>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => faceInputRef.current?.click()}
      className="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm"
    >
      上传参考图
    </button>
  )}

  {/* 手动填图床直链（优先于本地 base64 使用，体积小、apk 上不容易触发 400） */}
  <div className="pt-1">
    <label className="text-[11px] text-[#a38c75] block mb-1">或粘贴参考图的公网直链（图床上传后复制的图片链接）</label>
    <div className="flex gap-2">
      <input
        value={faceUrl}
        onChange={e => setFaceUrl(e.target.value)}
        placeholder="https://img.xxx.cv/f/xxxx/xxx.png"
        className="flex-1 text-[12px] p-2 rounded-lg border border-[#e8e1d5] bg-white focus:outline-none focus:border-[#c4b5a2]"
      />
      <button
        type="button"
        onClick={handleSaveFaceUrl}
        className="px-3 py-2 rounded-lg bg-[#8b7355] text-white text-[12px] font-bold shrink-0"
      >
        保存
      </button>
    </div>
  </div>
</div>
<div className="space-y-3">
  <div className="text-sm font-medium text-slate-700">你的参考图（合照时和角色参考图一起用，全角色共用）</div>
  <input
    ref={userFaceInputRef}
    type="file"
    accept="image/*"
    className="hidden"
    onChange={handleUserFaceChange}
  />
  {userFaceRef ? (
    <div className="space-y-3">
      <div className="w-28 h-28 rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
        <img src={userFaceRef.url || userFaceRef.dataUrl} alt="你的参考图" className="w-full h-full object-cover" />
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => userFaceInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm">替换参考图</button>
        <button type="button" onClick={handleDeleteUserFace} className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm">删除</button>
      </div>
    </div>
  ) : (
    <button type="button" onClick={() => userFaceInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-sm">上传你的参考图</button>
  )}

  {/* 手动填用户参考图公网直链 */}
  <div className="pt-1">
    <label className="text-[11px] text-[#a38c75] block mb-1">或粘贴你的参考图公网直链</label>
    <div className="flex gap-2">
      <input
        value={userFaceUrl}
        onChange={e => setUserFaceUrl(e.target.value)}
        placeholder="https://img.xxx.cv/f/xxxx/xxx.png"
        className="flex-1 text-[12px] p-2 rounded-lg border border-[#e8e1d5] bg-white focus:outline-none focus:border-[#c4b5a2]"
      />
      <button
        type="button"
        onClick={handleSaveUserFaceUrl}
        className="px-3 py-2 rounded-lg bg-[#8b7355] text-white text-[12px] font-bold shrink-0"
      >
        保存
      </button>
    </div>
  </div>
</div>
 <div>
 <label className="text-[12px] text-[#a38c75] mb-1 block">{char?.name || '角色'} 的外貌描述</label>
 <textarea
 value={charAppearance}
 onChange={e => setCharAppearance(e.target.value)}
 rows={3}
 className="w-full text-[13px] p-2.5 rounded-lg border border-[#e8e1d5] bg-[#fdfbf7] resize-none focus:outline-none focus:border-[#c4b5a2]"
 placeholder="例：皮肤是健康的润白...桃花眼...眼下泪痣..."
 />
 </div>

 <div>
 <label className="text-[12px] text-[#a38c75] mb-1 block">你的外貌描述（双人画面时才会带上，全角色共用）</label>
 <textarea
 value={userAppearance}
 onChange={e => setUserAppearance(e.target.value)}
 rows={3}
 className="w-full text-[13px] p-2.5 rounded-lg border border-[#e8e1d5] bg-[#fdfbf7] resize-none focus:outline-none focus:border-[#c4b5a2]"
 placeholder="例：年轻女性，棕色长卷发..."
 />
 </div>

 <button
 onClick={handleSaveLockFace}
 className="w-full py-2.5 rounded-lg bg-[#8b7355] text-white text-[13px] font-bold active:scale-[0.98] transition-transform"
 >
 保存锁脸设定
 </button>
 </div>

 {/* 生图 API 配置 */}
 <div className="bg-white rounded-xl border border-[#f0ebe1] shadow-sm p-4 space-y-4">
 <p className="text-[13px] font-bold text-[#8b7355]">生图 API（独立副 API，不占用聊天主 API）</p >

 <div>
 <label className="text-[12px] text-[#a38c75] mb-1 block">Base URL</label>
 <input
 value={baseUrl}
 onChange={e => setBaseUrl(e.target.value)}
 className="w-full text-[13px] p-2.5 rounded-lg border border-[#e8e1d5] bg-[#fdfbf7] focus:outline-none focus:border-[#c4b5a2]"
 placeholder="https://your-relay.com/v1"
 />
 </div>

 <div>
 <label className="text-[12px] text-[#a38c75] mb-1 block">API Key</label>
 <input
 value={apiKey}
 onChange={e => setApiKey(e.target.value)}
 type="password"
 className="w-full text-[13px] p-2.5 rounded-lg border border-[#e8e1d5] bg-[#fdfbf7] focus:outline-none focus:border-[#c4b5a2]"
 placeholder="sk-..."
 />
 </div>

 <div>
 <label className="text-[12px] text-[#a38c75] mb-1 block">Model</label>
 <input
 value={model}
 onChange={e => setModel(e.target.value)}
 className="w-full text-[13px] p-2.5 rounded-lg border border-[#e8e1d5] bg-[#fdfbf7] focus:outline-none focus:border-[#c4b5a2]"
 placeholder="模型名称"
 />
 </div>

 <button
 onClick={handleSaveApiConfig}
 className="w-full py-2.5 rounded-lg bg-[#8b7355] text-white text-[13px] font-bold active:scale-[0.98] transition-transform"
 >
 保存 API 配置
 </button>
 </div>
 </div>

 {/* 保存成功提示 */}
 {savedTick > 0 && (
 <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-[#8b7355] text-white text-[12px] px-4 py-2 rounded-full flex items-center gap-1.5 shadow-lg animate-fade-in">
<Check size={14} weight="bold" />
 已保存
 </div>
 )}
 </div>
 );
};
export default ImageGenSettingsApp;