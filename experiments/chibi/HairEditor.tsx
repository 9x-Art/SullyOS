/**
 * 本地最小适配桩（P1 3D 家园）：上游 HairEditor 是完整的 3D 手办捏人器，
 * 依赖 experiments/chibi 下 20+ 个 FaceControls / BodyControls / PartMirror 组件。
 * 本地 P1 只引入 3D 家园渲染底座，暂不搬整套捏人器，故以占位降级，
 * 保留导出签名让 HomeFigureEditor 零改动编译；点击手办柜编辑时给出明确提示。
 */
import React from 'react';

export function HairEditor(props: any) {
    const onChange = typeof props?.onChange === 'function' ? props.onChange : undefined;
    return <div className="p-6 text-center text-sm text-slate-600 space-y-3">
        <div className="text-base font-semibold">3D 手办精细捏脸暂未开放</div>
        <div>本版本已支持 3D 家园「我的家」渲染与互动，精细捏脸编辑器将在后续版本补齐。</div>
        {onChange && <button type="button" className="px-4 py-2 rounded-lg bg-slate-200 hover:bg-slate-300"
            onClick={() => props.onEnd?.()}>返回家园</button>}
    </div>;
}
