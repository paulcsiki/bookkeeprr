import { useLayout } from '@/responsive/useLayout';
import { CalendarPlaceProvider } from '@/features/calendar/calendarPlace';
import Calendar from './Calendar';
import CalendarTablet from './CalendarTablet';

/**
 * The Home stack's Calendar route: the phone calendar, or the tablet one (a
 * full-screen month grid with release popovers) on tablets and unfolded
 * foldables. The two are different components, so the place in the calendar
 * (view, month, selected day, filters) lives here and survives a fold.
 */
export default function CalendarScreen() {
  const tablet = useLayout().isTablet;
  return (
    <CalendarPlaceProvider>{tablet ? <CalendarTablet /> : <Calendar />}</CalendarPlaceProvider>
  );
}
