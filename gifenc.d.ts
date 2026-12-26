/**
 * gifenc 类型声明（该包未自带 .d.ts）。仅声明表情工坊 stickerEncoder.ts 用到的 API。
 */
declare module 'gifenc' {
    export interface GIFEncoderInstance {
        writeFrame(
            index: Uint8Array,
            width: number,
            height: number,
            options?: {
                palette?: number[][];
                delay?: number;
                repeat?: number;
                transparent?: boolean;
                transparentIndex?: number;
                dispose?: number;
                first?: boolean;
            },
        ): void;
        finish(): void;
        bytes(): Uint8Array<ArrayBuffer>;
        bytesView(): Uint8Array<ArrayBuffer>;
    }
    export function GIFEncoder(options?: { auto?: boolean; initialCapacity?: number }): GIFEncoderInstance;
}
