import { fetchCategories, fetchPostBySlug, fetchWalkingRouteCategories } from '@/services/wordpress';
import { resolveRootPostRoute } from '@/lib/postRoute';
import { articleMarkdown } from '@/lib/agentArticle';
import { extractAnswerSummary } from '@/lib/answerSummary';
import { articleDateText, articleTitle } from '@/lib/articlePublication';
import { publicOrigin } from '@/lib/agentPaths';

export async function editorial(path: string) {
  const [, root, category, slug] = path.split('/');
  const categories = await fetchCategories();
  if (!categories.length) throw new Error('Category service unavailable');
  const parent = categories.find(c => !c.parentId && c.slug === root);
  if (!parent) return null;
  const child = root === 'yuruyus-rotalari'
    ? (await fetchWalkingRouteCategories(categories, category))?.category
    : categories.find(c => c.parentId === parent.id && c.slug === category);
  if (slug ? !child : child) return null;
  const post = await fetchPostBySlug(slug ?? category);
  if (!post || post.slug !== (slug ?? category)) return null;
  if (child ? !post.categoryIds.includes(child.id) : !resolveRootPostRoute({
    mainCategorySlug: root, postSlug: post.slug, postCategoryIds: post.categoryIds, categories,
  })) return null;
  const { summaryHtml, contentHtml } = extractAnswerSummary(post.content, post.excerpt);
  const url = publicOrigin + path;
  const content = articleMarkdown(summaryHtml + '\n' + contentHtml, url);
  if (!content) return null;
  const faq = post.faq?.map(({ question, answer }) =>
    '### ' + articleMarkdown(question, url) + '\n\n' + articleMarkdown(answer, url));
  return [
    '# ' + articleTitle(post.title),
    'Yayın tarihi ' + articleDateText(post.publishedAt),
    post.modifiedAt && 'Güncelleme ' + articleDateText(post.modifiedAt),
    content,
    faq?.length && '## Sık sorulan sorular\n\n' + faq.join('\n\n'),
  ].filter(Boolean).join('\n\n');
}
