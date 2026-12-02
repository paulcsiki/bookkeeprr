import { HomePage } from './home/HomePage';
import { Hero } from './home/Hero';
import { FAQ, LINKS } from './home/data';
import { SITE_DESC, SITE_NAME, SITE_URL } from '../lib/seo';
import { getAppVersion } from '../lib/version';

export default async function Home(): Promise<React.JSX.Element> {
  const version = (await getAppVersion()).replace(/^v/, '');
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: SITE_NAME,
        description: SITE_DESC,
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        description: SITE_DESC,
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Docker, Linux, Web, iOS, iPadOS, Android',
        softwareVersion: version,
        license: 'https://opensource.org/licenses/MIT',
        isAccessibleForFree: true,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        downloadUrl: 'https://github.com/paulcsiki/bookkeeprr/pkgs/container/bookkeeprr',
        image: `${SITE_URL}/img/og-preview.png`,
        sameAs: [LINKS.github, LINKS.appStore, LINKS.googlePlay],
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/#faq-schema`,
        mainEntity: FAQ.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <a id="top"></a>
      <HomePage hero={<Hero />} />
    </>
  );
}
