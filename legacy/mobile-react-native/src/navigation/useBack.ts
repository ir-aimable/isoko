import { useNavigation, useNavigationState } from '@react-navigation/native';

/**
 * Returns a "go to the previous page" handler, or undefined when there is no
 * previous page (e.g. Home right after unlocking). Tabs remember their visit
 * history (see RootNavigator), so from a tab this returns to the last tab used.
 */
export function useBack(): (() => void) | undefined {
  const navigation = useNavigation();
  // Re-evaluated whenever the navigation state changes.
  const canGoBack = useNavigationState(() => navigation.canGoBack());
  return canGoBack ? () => navigation.goBack() : undefined;
}
