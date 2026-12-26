/** 对话校准「送达回执」标记：采用的版本可能气泡变少甚至为空，回执不保留任何消息正文。 */
export const calibratedDeliveryPrefix = 'chat_calibrated_delivery:';
export const calibratedDeliveryKey = (charId: string, messageId: string) =>
    calibratedDeliveryPrefix + JSON.stringify([charId, messageId]);
