import { HomePage } from './home/HomePage';
import { Hero } from './home/Hero';

export default function Home(): React.JSX.Element {
  return (
    <>
      <a id="top"></a>
      <HomePage hero={<Hero />} />
    </>
  );
}
