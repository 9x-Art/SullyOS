/**
 * 本地精简版（P0 随行桌宠适配）：只保留 PetChatCard 需要的 observeMessageMedia（滚动懒加载观察器）。
 * 上游完整版还依赖 emojiOriginals / roomTemplateAssets / silver-halo-textures 等银晕视觉体系，
 * 本地未引入该体系，故裁掉无关导出，避免把桌面宠物底座滚成整套上游媒体栈。
 */
type Watch = { observer: IntersectionObserver; targets: Map<Element, (near: boolean) => void> };
const watches = new WeakMap<Element, Watch>();

export function observeMessageMedia(element: Element, change: (near: boolean) => void) {
    const root = element.closest('.sully-chat-messages');
    if (!root || typeof IntersectionObserver === 'undefined') {
        change(true);
        return;
    }
    let watch = watches.get(root);
    if (!watch) {
        const targets: Watch['targets'] = new Map();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) targets.get(entry.target)?.(entry.isIntersecting);
        }, { root, rootMargin: '480px 0px' });
        watches.set(root, watch = { targets, observer });
    }
    watch.targets.set(element, change);
    watch.observer.observe(element);
    return () => {
        watch.targets.delete(element);
        watch.observer.unobserve(element);
        if (!watch.targets.size) {
            watch.observer.disconnect();
            watches.delete(root);
        }
    };
}
