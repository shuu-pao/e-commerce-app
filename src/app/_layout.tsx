import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { useFonts } from 'expo-font';
import { usePathname } from 'expo-router';
import { Drawer } from 'expo-router/drawer';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useAppState } from '@/data/hooks';
import { loadFromDevice } from '@/data/store';
import { authLinkAtStart, forgetAuthLink } from '@/data/supabase';
import { startSync, syncEnabled } from '@/data/sync';
import { hideBoot } from '@/ui/boot';
import { AutoSwitch, EventStatusBar } from '@/ui/EventStatus';
import { Catalog } from '@/ui/Catalog';
import { SetPassword } from '@/ui/SetPassword';
import { MENU_WIDTH, Sidebar, SLIM_MENU_WIDTH, slimMenuOn } from '@/ui/Sidebar';
import { SignIn } from '@/ui/SignIn';
import { colors, fonts, WIDE } from '@/ui/theme';
import { Txt } from '@/ui/Txt';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Figtree_400Regular,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
    Shrikhand: require('../../assets/fonts/brand.ttf'),
  });
  const ready = useAppState((s) => s.ready);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    loadFromDevice().catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);

  // On the web, don't wait for the fonts: Safari 26 can leave the promise expo-font waits on
  // unanswered, so every page sat on the loading screen until expo-font's 12 s timeout
  // (measured 2026-11-06, WebKit bug 305470). The fonts still apply the moment they arrive.
  const fontsReady = Platform.OS === 'web' || fontsLoaded || !!fontError;
  const show = fontsReady && (ready || !!loadError);
  useEffect(() => {
    if (!show) return;
    void SplashScreen.hideAsync();
    if (loadError) hideBoot();
  }, [show, loadError]);

  if (!show) return null;
  if (loadError) {
    return (
      <View style={styles.center}>
        <Txt variant="heading">The app couldn’t open its data</Txt>
        <Txt color={colors.body}>{loadError}</Txt>
        <Txt color={colors.body}>Close the app and open it again. If it keeps happening, check that this device has free storage.</Txt>
      </View>
    );
  }
  return (
    <>
      <StatusBar style="dark" />
      <Gate />
    </>
  );
}

function Gate() {
  const email = useAppState((s) => s.settings.signedInEmail);
  // A device that has synced before is the owner's: it goes straight to sign-in.
  // Everyone else sees the public catalog first.
  const ownerDevice = useAppState((s) => !!s.settings.lastPulledAt);
  const [signingIn, setSigningIn] = useState(false);
  // Opened from an invitation or password-reset email: choose a password first.
  const [link, setLink] = useState(authLinkAtStart);
  useEffect(() => (email ? startSync() : undefined), [email]);
  // An owner's device (public/index.html): the Sell screen's shapes while loading, and the
  // offline support, registered now so the first sign-in already makes the device sell offline.
  useEffect(() => {
    if (Platform.OS !== 'web' || !(ownerDevice || email)) return;
    localStorage.setItem('caracebu-owner', '1');
    (window as { __registerSW?: () => void }).__registerSW?.();
  }, [ownerDevice, email]);
  const catalog = syncEnabled && !link && !email && !ownerDevice && !signingIn;
  // The page's loading screen fades out here, or in the catalog once its products show.
  useEffect(() => {
    if (!catalog) hideBoot();
  }, [catalog]);
  if (syncEnabled && link) {
    const done = () => {
      forgetAuthLink();
      setLink(null);
    };
    return <SetPassword link={link} onDone={done} />;
  }
  if (syncEnabled && !email) {
    if (ownerDevice || signingIn) return <SignIn onBack={ownerDevice ? undefined : () => setSigningIn(false)} />;
    return <Catalog onSignIn={() => setSigningIn(true)} />;
  }
  return <AppDrawer />;
}

function AppDrawer() {
  const { width } = useWindowDimensions();
  const permanent = width >= WIDE;
  // While selling on a wide screen, the menu shrinks to icons so the products get more room (design review 8).
  const pathname = usePathname();
  const slim = permanent && slimMenuOn(pathname);
  return (
    <View style={{ flex: 1 }}>
      <Drawer
        drawerContent={(props) => <Sidebar {...props} permanent={permanent} slim={slim} />}
        backBehavior="history"
        screenOptions={{
          drawerType: permanent ? 'permanent' : 'front',
          headerLeft: permanent ? () => null : undefined, // no menu button while the sidebar is always open
          // Which event is on, on every page (round 9 question 5).
          headerRight: () => <EventStatusBar />,
          drawerStyle: { width: slim ? SLIM_MENU_WIDTH : MENU_WIDTH, backgroundColor: colors.surface, borderRightWidth: 0 },
          overlayColor: colors.scrim,
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.line },
          headerTitleStyle: { fontFamily: fonts.bold, fontSize: 18, color: colors.ink },
          headerTintColor: colors.ink,
          sceneStyle: { backgroundColor: colors.white },
        }}
      >
        <Drawer.Screen name="index" options={{ title: 'caracebu' }} />
        <Drawer.Screen name="sell" options={{ title: 'Sell' }} />
        <Drawer.Screen name="checkout" options={{ title: 'Checkout' }} />
        <Drawer.Screen name="home" options={{ title: 'Home' }} />
        <Drawer.Screen name="orders/index" options={{ title: 'All orders' }} />
        <Drawer.Screen name="orders/[id]" options={{ title: 'Order' }} />
        <Drawer.Screen name="reports" options={{ title: 'Reports' }} />
        <Drawer.Screen name="products/index" options={{ title: 'Products' }} />
        <Drawer.Screen name="products/[id]" options={{ title: 'Product' }} />
        <Drawer.Screen name="categories" options={{ title: 'Categories' }} />
        <Drawer.Screen name="events" options={{ title: 'Events' }} />
        <Drawer.Screen name="shop" options={{ title: 'Shop details' }} />
        <Drawer.Screen name="document" options={{ title: 'Invoice' }} />
      </Drawer>
      <AutoSwitch />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32, backgroundColor: colors.white },
});
