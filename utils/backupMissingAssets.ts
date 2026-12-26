/** 素材字段中文名映射 —— 从上游 #986 空间管家摘取的最小版本。 */
const names: Record<string, string> = {
    songs: '写歌', albumPic: '专辑封面', sully_music_state_v1: '音乐队列', sully_music_local_album_v1: '一起写的歌',
    characters: '角色', user_profile: '个人档案', messages: '聊天记录', themes: '聊天装扮',
    emojis: '表情包', gallery: '相册', journal_stickers: '日记贴纸', cc_custom_parts: '捏人自绘部件',
    assets: '应用素材', collab_assets: '协同工作附件', collab_messages: '协同工作消息',
    daily_schedule: '日程', bank_data: '银行', local: '本地设置',
    avatar: '头像', perCharAvatars: '角色专属用户头像', sprites: '立绘', chibi: 'Chibi',
    chibiStudio: '手办柜', home3D: '3D 家园', vrState: '彼方', like520: '520 形象', room: '小小窝', vr: '彼方形象',
    image: '图片', img: '图片', images: '图片', thumbnail: '缩略图', coverImage: '封面',
    wallpaper: '壁纸', backgroundImage: '背景图', background: '背景', dateBackground: '见面背景', dateEntryBackground: '入口背景',
    companionBackground: '陪伴背景', companionAvatar: '陪伴形象', videoAvatar: '视频模型',
    videoAvatarWardrobe: '视频模型衣柜', chatTheme: '聊天装扮', chatBackground: '聊天背景',
    customCss: '自定义样式', customIcons: '自定义图标', os_theme: '桌面外观',
    cameraSnapshotRef: '聊天拍照', metadata: '附加信息', content: '内容', data: '数据', assetId: '素材文件',
};
const shortLabel = (value: unknown) => String(value ?? '').replace(/[\r\n\t]/g, ' ').slice(0, 100);

export const backupAssetField = (key: string): string => Object.prototype.hasOwnProperty.call(names, key) ? names[key] : shortLabel(key);

