/** three 0.185 addons 中 meshopt_decoder.module.js 的运行时导出补类型（@types/three 未覆盖该文件）。 */
declare module 'three/addons/libs/meshopt_decoder.module.js' {
    export const MeshoptDecoder: {
        ready: Promise<void>;
        supported: boolean;
        decodeGltfBuffer: (...args: any[]) => any;
        decodeVertexBuffer: (...args: any[]) => any;
        decodeIndexBuffer: (...args: any[]) => any;
        useWorkers: (count: number) => void;
    };
}
