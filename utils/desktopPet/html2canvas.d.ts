/**
 * 本地未安装 html2canvas（P0 不引入该 npm 包）。
 * capturePetView 仅在桌宠「截图分享」时动态 import，运行时若缺包会由调用方 catch 降级；
 * 这里给出最小类型声明保证 tsc 通过，不产生运行时依赖。
 */
declare module 'html2canvas' {
    type Options = {
        backgroundColor?: string;
        scale?: number;
        width?: number;
        height?: number;
        x?: number;
        y?: number;
        useCORS?: boolean;
        allowTaint?: boolean;
        logging?: boolean;
        ignoreElements?: (el: Element) => boolean;
        onclone?: (doc: Document) => void;
    };
    const render: (element: Element, options?: Options) => Promise<HTMLCanvasElement>;
    export default render;
}
