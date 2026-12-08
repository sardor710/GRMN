import { productPath } from "../catalog/product-url.ts";
import type {
  CMSProduct,
  CMSBlog,
  SEOCheckItem,
  SEOScoreReport,
  PageSEOAudit,
} from "@/lib/cms/types";
import { generateProductSeo, seoKind } from "./generate.ts";

/** Visible text of a blog body (HTML from CKEditor, or older plain text). */
export function blogText(value: string | undefined): string {
  return String(value ?? "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function calculateGrade(score: number): {
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  status: 'excellent' | 'good' | 'needs_work' | 'critical';
} {
  if (score >= 90) return { grade: 'A+', status: 'excellent' };
  if (score >= 80) return { grade: 'A', status: 'excellent' };
  if (score >= 70) return { grade: 'B', status: 'good' };
  if (score >= 55) return { grade: 'C', status: 'needs_work' };
  if (score >= 40) return { grade: 'D', status: 'needs_work' };
  return { grade: 'F', status: 'critical' };
}

// ---------------------------------------------------------------------------
// Product SEO Analyzer
// ---------------------------------------------------------------------------

export function analyzeProductSEO(product: Partial<CMSProduct>): SEOScoreReport {
  const checks: SEOCheckItem[] = [];
  const suggestions: string[] = [];
  const suggestionKeys: string[] = [];
  let score = 100;

  const title = (product.seoTitle || product.name || '').trim();
  const description = (product.seoDescription || product.description || '').trim();
  const keywords = product.focusKeywords || [];
  const specs = product.specs || [];
  const image = product.image || product.ogImage || '';

  // 1. Title Checks (25 pts max)
  if (!title) {
    checks.push({
      id: 'title_missing',
      label: 'Meta Title',
      status: 'fail',
      message: 'Product is missing a meta title.',
      messageKey: 'product.check.title_missing_fail',
      impact: 'high',
    });
    suggestions.push('Add a descriptive SEO title containing the product model and brand name.'); suggestionKeys.push('product.suggestion.s1');
    score -= 25;
  } else if (title.length < 35) {
    checks.push({
      id: 'title_length',
      label: 'Meta Title Length',
      status: 'warning',
      message: `Title is only ${title.length} characters (ideal: 45–65). Too brief for search intent.`,
      messageKey: 'product.check.title_length_warning',
      params: { n: title.length },
      impact: 'medium',
    });
    suggestions.push('Expand title with key features or family name (e.g. "fēnix 8 AMOLED | Multisport GPS Smartwatch").'); suggestionKeys.push('product.suggestion.s2');
    score -= 10;
  } else if (title.length > 70) {
    checks.push({
      id: 'title_length',
      label: 'Meta Title Length',
      status: 'warning',
      message: `Title is ${title.length} characters. It may get truncated in Google search results.`,
      messageKey: 'product.check.title_length_warning2',
      params: { n: title.length },
      impact: 'low',
    });
    suggestions.push('Shorten title to under 65 characters to prevent snippet ellipsis.'); suggestionKeys.push('product.suggestion.s3');
    score -= 5;
  } else {
    checks.push({
      id: 'title_length',
      label: 'Meta Title Length',
      status: 'pass',
      message: `Optimal length (${title.length} characters). Renders cleanly in search snippets.`,
      messageKey: 'product.check.title_length_pass',
      params: { n: title.length },
      impact: 'low',
    });
  }

  // Brand in Title
  if (title && !title.toLowerCase().includes('garmin')) {
    checks.push({
      id: 'title_brand',
      label: 'Brand Presence',
      status: 'warning',
      message: 'Title does not include "Garmin" brand keyword.',
      messageKey: 'product.check.title_brand_warning',
      impact: 'medium',
    });
    suggestions.push('Append "| Garmin" or "Garmin" to capture high-authority branded searches.'); suggestionKeys.push('product.suggestion.s4');
    score -= 8;
  } else if (title) {
    checks.push({
      id: 'title_brand',
      label: 'Brand Presence',
      status: 'pass',
      message: 'Includes official Garmin brand anchor.',
      messageKey: 'product.check.title_brand_pass',
      impact: 'low',
    });
  }

  // 2. Meta Description Checks (25 pts max)
  if (!description) {
    checks.push({
      id: 'desc_missing',
      label: 'Meta Description',
      status: 'fail',
      message: 'No meta description found. Search engines will generate an arbitrary snippet.',
      messageKey: 'product.check.desc_missing_fail',
      impact: 'high',
    });
    suggestions.push('Write an engaging meta description highlighting top specs and key buying benefits.'); suggestionKeys.push('product.suggestion.s5');
    score -= 25;
  } else if (description.length < 80) {
    checks.push({
      id: 'desc_length',
      label: 'Description Length',
      status: 'warning',
      message: `Description is ${description.length} characters (ideal: 120–160). Too short for rich previews.`,
      messageKey: 'product.check.desc_length_warning',
      params: { n: description.length },
      impact: 'medium',
    });
    suggestions.push('Include more battery life or GPS display details to reach ~140 characters.'); suggestionKeys.push('product.suggestion.s6');
    score -= 10;
  } else if (description.length > 175) {
    checks.push({
      id: 'desc_length',
      label: 'Description Length',
      status: 'warning',
      message: `Description is ${description.length} characters and will truncate on mobile search results.`,
      messageKey: 'product.check.desc_length_warning2',
      params: { n: description.length },
      impact: 'low',
    });
    suggestions.push('Trim description to under 160 characters.'); suggestionKeys.push('product.suggestion.s7');
    score -= 5;
  } else {
    checks.push({
      id: 'desc_length',
      label: 'Description Length',
      status: 'pass',
      message: `Optimal length (${description.length} characters). Fits full snippet length.`,
      messageKey: 'product.check.desc_length_pass',
      params: { n: description.length },
      impact: 'low',
    });
  }

  // 3. Keyword Density Checks (20 pts max)
  if (keywords.length === 0) {
    checks.push({
      id: 'keywords_missing',
      label: 'Focus Keywords',
      status: 'warning',
      message: 'No target focus keywords assigned to this product.',
      messageKey: 'product.check.keywords_missing_warning',
      impact: 'medium',
    });
    suggestions.push('Add 3-5 focus keywords (e.g. "multisport GPS watch", "Garmin fenix 8 review").'); suggestionKeys.push('product.suggestion.s8');
    score -= 15;
  } else {
    let matched = 0;
    const lowerText = `${title} ${description}`.toLowerCase();
    keywords.forEach((kw) => {
      if (lowerText.includes(kw.toLowerCase().trim())) matched++;
    });

    if (matched === 0) {
      checks.push({
        id: 'keywords_match',
        label: 'Keyword Optimization',
        status: 'warning',
        message: 'None of the target focus keywords appear in the title or description.',
      messageKey: 'product.check.keywords_match_warning',
        impact: 'medium',
      });
      suggestions.push('Naturally insert primary focus keywords into the meta title or first sentence.'); suggestionKeys.push('product.suggestion.s9');
      score -= 10;
    } else {
      checks.push({
        id: 'keywords_match',
        label: 'Keyword Optimization',
        status: 'pass',
        message: `${matched}/${keywords.length} target keywords aligned across meta headers.`,
      messageKey: 'product.check.keywords_match_pass',
      params: { matched: matched, total: keywords.length },
        impact: 'low',
      });
    }
  }

  // 4. Structured Data & Rich Snippet Readiness (15 pts max)
  if (specs.length >= 3 && product.price && image) {
    checks.push({
      id: 'schema_readiness',
      label: 'Google Rich Snippet Schema',
      status: 'pass',
      message: 'Product has complete price, specs, and image for Google Product JSON-LD.',
      messageKey: 'product.check.schema_readiness_pass',
      impact: 'low',
    });
  } else {
    checks.push({
      id: 'schema_readiness',
      label: 'Google Rich Snippet Schema',
      status: 'warning',
      message: 'Missing complete specifications or pricing for maximal Google rich result badges.',
      messageKey: 'product.check.schema_readiness_warning',
      impact: 'medium',
    });
    score -= 10;
  }

  // 5. Visual / Social OpenGraph (15 pts max)
  if (image) {
    checks.push({
      id: 'og_image',
      label: 'Social Share & OpenGraph Media',
      status: 'pass',
      message: 'High-resolution product image available for Facebook/Twitter share cards.',
      messageKey: 'product.check.og_image_pass',
      impact: 'low',
    });
  } else {
    checks.push({
      id: 'og_image',
      label: 'Social Share & OpenGraph Media',
      status: 'fail',
      message: 'No featured preview image. Social shares will display blank placeholders.',
      messageKey: 'product.check.og_image_fail',
      impact: 'high',
    });
    score -= 15;
  }

  // Normalization
  score = Math.max(10, Math.min(100, score));
  const { grade, status } = calculateGrade(score);

  return {
    score,
    grade,
    status,
    checks,
    suggestions: suggestions.length > 0 ? suggestions : ['Product SEO is fully optimized for top Google search visibility!'],
    suggestionKeys: suggestionKeys.length > 0 ? suggestionKeys : ['product.suggestion.allGood'],
  };
}

// ---------------------------------------------------------------------------
// Blog SEO Analyzer
// ---------------------------------------------------------------------------

export function analyzeBlogSEO(blog: Partial<CMSBlog>): SEOScoreReport {
  const checks: SEOCheckItem[] = [];
  const suggestions: string[] = [];
  const suggestionKeys: string[] = [];
  let score = 100;

  const title = (blog.seoTitle || blog.title || '').trim();
  const description = (blog.seoDescription || blog.excerpt || '').trim();
  const keywords = blog.focusKeywords || [];
  // Blog bodies are CKEditor HTML (2026-12-08): count and search the visible text, not tags or attributes.
  const content = blogText(blog.content);
  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;
  const image = blog.coverImage || blog.ogImage || '';

  // 1. Title Checks
  if (!title) {
    checks.push({
      id: 'blog_title_missing',
      label: 'Meta Title',
      status: 'fail',
      message: 'Article is missing an SEO title.',
      messageKey: 'blog.check.blog_title_missing_fail',
      impact: 'high',
    });
    score -= 25;
  } else if (title.length < 30) {
    checks.push({
      id: 'blog_title_length',
      label: 'Meta Title Length',
      status: 'warning',
      message: `Title is ${title.length} characters (ideal: 45–65). Too short for article search queries.`,
      messageKey: 'blog.check.blog_title_length_warning',
      params: { n: title.length },
      impact: 'medium',
    });
    score -= 10;
  } else if (title.length > 70) {
    checks.push({
      id: 'blog_title_length',
      label: 'Meta Title Length',
      status: 'warning',
      message: `Title is ${title.length} characters. Will truncate on Google search snippets.`,
      messageKey: 'blog.check.blog_title_length_warning2',
      params: { n: title.length },
      impact: 'low',
    });
    score -= 5;
  } else {
    checks.push({
      id: 'blog_title_length',
      label: 'Meta Title Length',
      status: 'pass',
      message: `Ideal title length (${title.length} characters).`,
      messageKey: 'blog.check.blog_title_length_pass',
      params: { n: title.length },
      impact: 'low',
    });
  }

  // 2. Meta Description Checks
  if (!description) {
    checks.push({
      id: 'blog_desc_missing',
      label: 'Meta Description',
      status: 'fail',
      message: 'No meta description or article excerpt defined.',
      messageKey: 'blog.check.blog_desc_missing_fail',
      impact: 'high',
    });
    score -= 25;
  } else if (description.length < 80) {
    checks.push({
      id: 'blog_desc_length',
      label: 'Description Length',
      status: 'warning',
      message: `Description is ${description.length} chars (ideal: 120–160).`,
      messageKey: 'blog.check.blog_desc_length_warning',
      params: { n: description.length },
      impact: 'medium',
    });
    score -= 10;
  } else {
    checks.push({
      id: 'blog_desc_length',
      label: 'Description Length',
      status: 'pass',
      message: `Optimal article summary (${description.length} characters).`,
      messageKey: 'blog.check.blog_desc_length_pass',
      params: { n: description.length },
      impact: 'low',
    });
  }

  // 3. Article Content Depth (E-E-A-T)
  if (wordCount < 150) {
    checks.push({
      id: 'blog_word_count',
      label: 'Content Depth',
      status: 'warning',
      message: `Thin content detected (${wordCount} words). High-ranking articles typically exceed 400+ words.`,
      messageKey: 'blog.check.blog_word_count_warning',
      params: { n: wordCount },
      impact: 'high',
    });
    suggestions.push('Add in-depth training tips, device walkthroughs, or athlete insights.'); suggestionKeys.push('blog.suggestion.s1');
    score -= 15;
  } else {
    checks.push({
      id: 'blog_word_count',
      label: 'Content Depth',
      status: 'pass',
      message: `Substantial content depth (${wordCount} words).`,
      messageKey: 'blog.check.blog_word_count_pass',
      params: { n: wordCount },
      impact: 'low',
    });
  }

  // 4. Focus Keywords Check
  if (keywords.length === 0) {
    checks.push({
      id: 'blog_keywords_missing',
      label: 'Focus Keywords',
      status: 'warning',
      message: 'No focus search keywords assigned to this article.',
      messageKey: 'blog.check.blog_keywords_missing_warning',
      impact: 'medium',
    });
    score -= 10;
  } else {
    checks.push({
      id: 'blog_keywords_match',
      label: 'Focus Keywords',
      status: 'pass',
      message: `${keywords.length} target search keywords configured for article indexing.`,
      messageKey: 'blog.check.blog_keywords_match_pass',
      params: { total: keywords.length },
      impact: 'low',
    });
  }

  // 4. Author & Trustworthiness
  if (blog.author && blog.author.trim() !== '') {
    checks.push({
      id: 'blog_author',
      label: 'E-E-A-T Author Signal',
      status: 'pass',
      message: `Attributed to author "${blog.author}".`,
      messageKey: 'blog.check.blog_author_pass',
      params: { author: blog.author },
      impact: 'low',
    });
  } else {
    checks.push({
      id: 'blog_author',
      label: 'E-E-A-T Author Signal',
      status: 'warning',
      message: 'Missing named author for Google editorial trust score.',
      messageKey: 'blog.check.blog_author_warning',
      impact: 'low',
    });
    score -= 8;
  }

  // 5. Featured Image & Social Cards
  if (image) {
    checks.push({
      id: 'blog_image',
      label: 'Cover & Social Media Media',
      status: 'pass',
      message: 'Cover image ready for OpenGraph and Article rich snippets.',
      messageKey: 'blog.check.blog_image_pass',
      impact: 'low',
    });
  } else {
    checks.push({
      id: 'blog_image',
      label: 'Cover & Social Media Media',
      status: 'fail',
      message: 'No cover image assigned to blog post.',
      messageKey: 'blog.check.blog_image_fail',
      impact: 'high',
    });
    score -= 15;
  }

  score = Math.max(10, Math.min(100, score));
  const { grade, status } = calculateGrade(score);

  return {
    score,
    grade,
    status,
    checks,
    suggestions: suggestions.length > 0 ? suggestions : ['Blog article SEO is in excellent standing.'],
    suggestionKeys: suggestionKeys.length > 0 ? suggestionKeys : ['blog.suggestion.allGood'],
  };
}

// ---------------------------------------------------------------------------
// 1-Click Smart SEO Meta Generators
// ---------------------------------------------------------------------------

export function generateProductSEOMeta(product: Partial<CMSProduct>): {
  seoTitle: string;
  seoDescription: string;
  focusKeywords: string[];
} {
  const categoryPath = [product.category, product.subCategory].filter((value): value is string => Boolean(value));
  const seo = generateProductSeo(
    {
      name: product.name || 'Garmin',
      family: product.family,
      kind: seoKind(categoryPath),
      categoryName: product.subCategory || product.category,
      description: product.description,
      specs: product.specs,
    },
    'en',
  );
  return { seoTitle: seo.title, seoDescription: seo.description, focusKeywords: seo.keywords };
}

export function generateBlogSEOMeta(blog: Partial<CMSBlog>): {
  seoTitle: string;
  seoDescription: string;
  focusKeywords: string[];
} {
  const title = `${blog.title || 'Garmin Story'} | Garmin Fitness & Tech Blog`;
  let description = (blog.excerpt || blogText(blog.content).slice(0, 300) || 'Read our in-depth fitness, smartwatch, and adventure guides.')
    .replace(/[#*`]/g, '')
    .trim();

  if (description.length < 110) {
    description += ' Learn expert tips, athlete workouts, and smartwatch features from Garmin.';
  }
  if (description.length > 160) {
    description = description.slice(0, 155).trim() + '...';
  }

  const focusKeywords = [
    blog.category || 'Garmin Fitness',
    `${(blog.title || '').split(' ').slice(0, 3).join(' ')} guide`,
    'Garmin smartwatch tips',
    'fitness tracking',
  ];

  return {
    seoTitle: title.slice(0, 65),
    seoDescription: description,
    focusKeywords,
  };
}

// ---------------------------------------------------------------------------
// Site-Wide SEO Audit Aggregator
// ---------------------------------------------------------------------------

export function getSiteSEOAudit(
  products: CMSProduct[],
  blogs: CMSBlog[]
): {
  overallScore: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  stats: {
    totalPages: number;
    excellent: number;
    good: number;
    needsWork: number;
    critical: number;
    missingDescriptions: number;
    missingKeywords: number;
  };
  pages: PageSEOAudit[];
} {
  const pages: PageSEOAudit[] = [];
  let totalScore = 0;
  let missingDescriptions = 0;
  let missingKeywords = 0;

  // Audit Products
  products.forEach((p) => {
    const report = analyzeProductSEO(p);
    totalScore += report.score;
    if (!p.seoDescription && !p.description) missingDescriptions++;
    if (!p.focusKeywords || p.focusKeywords.length === 0) missingKeywords++;

    pages.push({
      id: p.id,
      title: p.name,
      type: 'product',
      url: productPath(p.productCode ?? p.id),
      seoTitle: p.seoTitle || `${p.name} | Garmin`,
      seoDescription: p.seoDescription || p.description,
      score: report.score,
      status: report.status,
      issuesCount: report.checks.filter((c) => c.status !== 'pass').length,
      lastUpdated: p.createdAt,
    });
  });

  // Audit Blogs
  blogs.forEach((b) => {
    const report = analyzeBlogSEO(b);
    totalScore += report.score;
    if (!b.seoDescription && !b.excerpt) missingDescriptions++;
    if (!b.focusKeywords || b.focusKeywords.length === 0) missingKeywords++;

    pages.push({
      id: b.id,
      title: b.title,
      type: 'blog',
      url: `/blog/${b.slug}`,
      seoTitle: b.seoTitle || `${b.title} | Garmin Blog`,
      seoDescription: b.seoDescription || b.excerpt,
      score: report.score,
      status: report.status,
      issuesCount: report.checks.filter((c) => c.status !== 'pass').length,
      lastUpdated: b.publishedAt || b.createdAt,
    });
  });

  const totalPages = pages.length || 1;
  const overallScore = Math.round(totalScore / totalPages);
  const { grade } = calculateGrade(overallScore);

  const stats = {
    totalPages: pages.length,
    excellent: pages.filter((p) => p.status === 'excellent').length,
    good: pages.filter((p) => p.status === 'good').length,
    needsWork: pages.filter((p) => p.status === 'needs_work').length,
    critical: pages.filter((p) => p.status === 'critical').length,
    missingDescriptions,
    missingKeywords,
  };

  return {
    overallScore,
    grade,
    stats,
    pages,
  };
}
