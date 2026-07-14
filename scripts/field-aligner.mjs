// field-aligner —— 字段名模糊匹配
// 从 caijiqi-kaifa/electron/erp/field-registry.ts 的 matchCollectorField 抽取并通用化。
// 纯函数（Node ESM，零依赖）。词汇表可注入，默认提供一份通用示例词表。

/**
 * 归一化字段名：转小写、去除 _ - 空格
 */
export function normalize(name) {
  return String(name).toLowerCase().replace(/[_\-\s]/g, '');
}

/**
 * 最长公共子串长度（用于模糊匹配评分）
 */
export function longestCommonSubstring(a, b) {
  if (!a || !b) return 0;
  const dp = new Array(b.length + 1).fill(0);
  let max = 0;
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev + 1;
        if (dp[j] > max) max = dp[j];
      } else {
        dp[j] = 0;
      }
      prev = tmp;
    }
  }
  return max;
}

/**
 * 规范词汇表为统一结构：[{ key, aliases:[...] }]
 * 支持两种输入：
 *   - { key: ['别名1','别名2'] }
 *   - [{ key, aliases: [...] }]
 */
export function buildVocabulary(input) {
  if (Array.isArray(input)) {
    return input.map((e) => ({
      key: e.key,
      aliases: Array.isArray(e.aliases) ? e.aliases.slice() : [],
    }));
  }
  return Object.entries(input).map(([key, aliases]) => ({
    key,
    aliases: Array.isArray(aliases) ? aliases.slice() : [aliases],
  }));
}

/**
 * 单字段匹配
 * @param {string} fieldName 待匹配的字段名
 * @param {object|array} vocabulary 词汇表（可注入）
 * @param {object} [opts] { fuzzyThreshold=0.6 }
 * @returns {{ key:string|null, matched:boolean, score:number, via:'exact'|'fuzzy'|'none' }}
 */
export function matchField(fieldName, vocabulary, opts = {}) {
  const vocab = buildVocabulary(vocabulary);
  const threshold = opts.fuzzyThreshold ?? 0.6;
  const n = normalize(fieldName);

  // 1) 精确匹配：key 或任一别名
  for (const entry of vocab) {
    if (normalize(entry.key) === n) return { key: entry.key, matched: true, score: 1, via: 'exact' };
    for (const alias of entry.aliases) {
      if (normalize(alias) === n) return { key: entry.key, matched: true, score: 1, via: 'exact' };
    }
  }

  // 2) 模糊匹配：基于最长公共子串（LCS）评分，对嵌入别名更友好
  let best = null;
  for (const entry of vocab) {
    const candidates = [entry.key, ...entry.aliases].map(normalize);
    for (const c of candidates) {
      if (!c) continue;
      const lcsLen = longestCommonSubstring(n, c);
      const score = lcsLen / Math.max(c.length, n.length, 1);
      if (!best || score > best.score) {
        best = { key: entry.key, matched: score >= threshold, score, via: score >= threshold ? 'fuzzy' : 'none' };
      }
    }
  }
  if (best && best.score >= threshold) return best;
  return { key: null, matched: false, score: best ? best.score : 0, via: 'none' };
}

/**
 * 批量匹配
 * @returns {Record<string, { key:string|null, matched:boolean, via:string }>}
 */
export function batchMatchFields(fieldNames, vocabulary, opts = {}) {
  const out = {};
  for (const f of fieldNames) {
    const r = matchField(f, vocabulary, opts);
    out[f] = { key: r.key, matched: r.matched, via: r.via };
  }
  return out;
}

/**
 * 默认通用示例词表（电商 / 通用字段，可整份替换）
 */
export const DEFAULT_VOCABULARY = buildVocabulary({
  title: ['标题', '名称', '商品标题', '产品名称', 'name', 'productName', 'product_name'],
  price: ['价格', '售价', '现价', 'price', 'salePrice', 'currentPrice'],
  sku: ['SKU', '货号', '商品编号', 'sku', 'productId', 'itemId'],
  stock: ['库存', '库存数量', 'stock', 'inventory', 'quantity', 'stockQuantity'],
  category: ['分类', '类目', '类别', 'category', 'categoryName', 'cat'],
  brand: ['品牌', 'brand', 'brandName', 'manufacturer'],
  image: ['主图', '图片', '图片地址', 'image', 'imageUrl', 'mainImage', 'img'],
  url: ['链接', '商品链接', '详情页', 'url', 'link', 'productUrl', 'href'],
  description: ['描述', '详情', '简介', 'description', 'desc', 'longDescription', 'detail'],
  weight: ['重量', '毛重', 'weight', 'itemWeight', 'productWeight'],
  dimensions: ['尺寸', '规格尺寸', '长宽高', 'dimensions', 'size', 'productDimensions'],
  rating: ['评分', '星级', 'rating', 'stars', 'score'],
  reviewCount: ['评论数', '评价数', 'reviewCount', 'reviews', 'review_count'],
});

// ───────────────────────── 自测 ─────────────────────────
function _assert(name, cond) {
  if (!cond) { console.error('FAIL:', name); process.exitCode = 1; }
  else console.log('PASS:', name);
}

if (process.argv.includes('--selftest')) {
  const V = DEFAULT_VOCABULARY;

  // 精确：中文
  let r = matchField('商品标题', V);
  _assert('zh title exact', r.matched && r.key === 'title' && r.via === 'exact');

  // 精确：英文别名（驼峰）
  r = matchField('product_name', V);
  _assert('en alias snake', r.matched && r.key === 'title');

  // 精确：英文 key
  r = matchField('Title', V);
  _assert('en key', r.matched && r.key === 'title');

  // 未匹配
  r = matchField('mystery_field_xyz', V);
  _assert('unknown -> none', !r.matched && r.key === null);

  // 模糊：字段名是更长的描述串，包含别名「商品标题」作为子串
  r = matchField('商品标题描述', V);
  _assert('fuzzy contains alias', r.matched && r.key === 'title' && r.via === 'fuzzy');

  // 批量
  const batch = batchMatchFields(['名称', '价格', 'unknownX'], V);
  _assert('batch size', Object.keys(batch).length === 3);
  _assert('batch name->title', batch['名称'].key === 'title');
  _assert('batch unknown->null', batch['unknownX'].key === null);

  // 注入自定义词表
  const custom = buildVocabulary({ order_no: ['订单号', '单号', 'orderNumber'] });
  r = matchField('订单号', custom);
  _assert('custom vocab', r.matched && r.key === 'order_no');

  // normalize
  _assert('normalize', normalize('Product_Name') === 'productname');

  console.log('field-aligner self-test done.');
}
