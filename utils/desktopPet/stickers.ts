import {chatSize,exportSize,gifSize,reactions} from './stickerCatalog';
export * from './stickerCatalog';
// 本地 fork 砍掉私聊投递（deliverStickerPack 依赖 stickerDelivery/DB/云签收），只保留导出。

export type StickerVariant='chat'|'gif'|'apng';
export async function drawReaction(scene:typeof reactions[number],draw:(scene:number,phase:number)=>HTMLCanvasElement,signal:AbortSignal,variant:StickerVariant='chat'){
    const index=reactions.indexOf(scene);
    const {encode}=await import('./stickerPump');
    signal.throwIfAborted();
    const size=variant==='gif'?gifSize:variant==='chat'?chatSize:exportSize;
    return encode(size,scene.frames,40,variant,signal,(ctx,i)=>{
        // Start on the chosen key pose even in apps that only display a static PNG.
        const phase=((i+scene.start)%scene.frames)/scene.frames;
        ctx.drawImage(draw(index,phase),0,0,size,size);
    });
}
