import type { BlogPost } from '@/types/WordPress';
import type { TocHeading } from '@/lib/articleToc';
import { articleDateText, articleTitle } from '@/lib/articlePublication';
import { coordinatesInRouteSearchArea } from '@/lib/transit/route-search-area';
import { extractTrainSchedules } from '@/lib/trainSchedules';
import TrainDepartures from './TrainDepartures';
import GuideStartOptions from './GuideStartOptions';
import AnswerSummary from './AnswerSummary';
import ArticleCover from './ArticleCover';
import ArticleByline from './ArticleByline';
import ArticleToc from './ArticleToc';
import PostTransitWidget from './PostTransitWidget';

interface Props {
  post: BlogPost;
  category: string;
  summary: string;
  content: string;
  headings: TocHeading[];
  links: { label: string; href: string }[];
}

export default function ArticleIntro({ post, category, summary, content, headings, links }: Props) {
  const date = post.modifiedAt || post.publishedAt;
  const trains = category === 'saat-bilgileri' ? extractTrainSchedules(post.slug, summary + content) : [];
  const isGuide = category === 'ulasim-rehberi';
  // A WordPress edit does not imply that the transit details were verified that day.
  const checked = isGuide && content.match(/Bilgiler son olarak (\d{1,2} \p{L}+ \d{4}) tarihinde kontrol edilmiştir\./u)?.[1];
  return (
    <div data-article-intro className="flex min-w-0 flex-col">
      <h1 className="order-1 mb-1 text-[22px] font-bold leading-tight text-brand-dark-blue md:mb-4 md:text-2xl">
        {articleTitle(post.title)}
      </h1>
      <p className="order-2 mb-3 text-xs leading-4 text-gray-600 md:hidden">
        {post.modifiedAt ? 'Yazı güncellendi' : 'Yayın tarihi'} <time dateTime={date}>{articleDateText(date).replace(/\s+\d\d:\d\d$/, '')}</time>
        {checked && <span className="block">Rehberde belirtilen son kontrol {checked}</span>}
      </p>
      <div className="order-3 min-w-0">
        {trains.length > 0 && <TrainDepartures groups={trains} />}
        <AnswerSummary html={summary} />
        {post.location && (coordinatesInRouteSearchArea(post.location.latitude, post.location.longitude)
          || (isGuide && post.location.latitude >= 35 && post.location.latitude <= 43 && post.location.longitude >= 25 && post.location.longitude <= 46)) && (
          <PostTransitWidget postTitle={post.title} destination={post.location} useDirectionsLink={isGuide} />
        )}
      </div>
      <div className="order-4 min-w-0">
        {links.length > 0 && (
          <nav aria-label="Rehber kısayolları" className="mb-3 flex flex-wrap gap-1.5">
            {links.map(link => (
              <a key={link.href} href={link.href} data-analytics-action="guide_section"
                className="inline-flex min-h-11 items-center rounded-lg bg-blue-50 px-2.5 py-2 text-[13px] font-semibold text-brand-dark-blue hover:bg-blue-100 md:px-4 md:text-sm">
                {link.label}
              </a>
            ))}
          </nav>
        )}
        {isGuide && <GuideStartOptions post={post} content={content} />}
        <ArticleToc headings={headings} />
      </div>
      <div className="order-5 md:order-first"><ArticleCover post={post} categorySlug={category} /></div>
      <div className="order-6 md:order-2"><ArticleByline post={post} /></div>
    </div>
  );
}
