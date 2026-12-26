/**
 * 本地最小适配桩（P1 3D 家园）：上游 useFigurePreview 依赖完整 3D 捏人器，
 * 这里返回空预览，配合 HairEditor 占位降级，保证 HomeFigureEditor 零改动编译。
 */
export function useFigurePreview(_value: any, _interacting: boolean) {
    return { preview: undefined as any, deferred: false };
}
