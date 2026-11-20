// 工厂评价标签（纯数据，客户端和服务端共用；存储逻辑在 factoryReviews.ts）
export const REVIEW_TAGS = ["onTime", "goodPack", "asDescribed", "responsive", "fairPrice"] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];