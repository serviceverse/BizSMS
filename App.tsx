import React, { useContext } from "react";
import { StatusBar } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PaperProvider } from "react-native-paper";
import TabNavigator from "./src/navigation/TabNavigator";
import { AppProvider, AppContext } from "./src/context/AppContext";
import { useCallReceiverListener } from "./src/hooks/useCallReceiverListener";
import AuthGate from "./src/screens/AuthGate";
import { useAppTheme } from "./src/theme/theme";

function Root() {
  useCallReceiverListener();
  return <TabNavigator />;
}

function MainNavigator({ navTheme }: { navTheme: any }) {
  const { authenticated, setAuthenticated, syncClientProfile } = useContext(AppContext);

  return (
    <NavigationContainer theme={navTheme}>
      {authenticated ? (
        <Root />
      ) : (
        <AuthGate
          onAuthenticated={() => setAuthenticated(true)}
          onClientLoaded={(client) => syncClientProfile(client)}
        />
      )}
    </NavigationContainer>
  );
}

const App = () => {
  const { isDark, colors, paperTheme, navigationTheme } = useAppTheme();

  return (
    <AppProvider>
      <PaperProvider theme={paperTheme}>
        <SafeAreaProvider>
          <StatusBar
            barStyle={isDark ? "light-content" : "dark-content"}
            backgroundColor={colors.bgCanvas}
          />
          <MainNavigator navTheme={navigationTheme} />
        </SafeAreaProvider>
      </PaperProvider>
    </AppProvider>
  );
};

export default App;
