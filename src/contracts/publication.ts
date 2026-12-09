import type { TextSpan } from "./document.ts";

/** 公開フィードに示す情報。所有者IDや認証情報は含めない。 */
export interface ArticleCard {
  id: string;
  title: string;
  excerpt: string;
  author: string;
  tags: string[];
  publishedAt: string;
}
export interface PublicArticle extends ArticleCard {
  text: string;
  spans: TextSpan[];
  authorBio: string;
}
export interface PublicProfile { displayName: string; bio: string }
export interface ArticlePage { articles: ArticleCard[]; nextCursor: string | null }
