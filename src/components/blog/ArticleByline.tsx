import type { BlogPost } from '@/types/WordPress';
import { articleAuthor, articleDateText } from '@/lib/articlePublication';

export default function ArticleByline({ post }: { post: BlogPost }) {
  const author = articleAuthor(post.author);
  return (
    <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-gray-600">
      {author && (
        <span>
          Yazar <a href={author.url} rel="author" className="font-medium text-brand-soft-blue underline underline-offset-2">{author.name}</a>
        </span>
      )}
      <span className={post.modifiedAt ? undefined : "hidden md:inline"}>Yayın <time dateTime={post.publishedAt}>{articleDateText(post.publishedAt)}</time></span>
      {post.modifiedAt && (
        <span className="hidden md:inline">Güncelleme <time dateTime={post.modifiedAt}>{articleDateText(post.modifiedAt)}</time></span>
      )}
    </div>
  );
}
