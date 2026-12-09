import React, { useEffect } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useNavigation } from "@react-navigation/native";
import DashboardScreen from "../screens/DashboardScreen";
import DialerScreen from "../screens/DialerScreen";
import MessagesScreen from "../screens/MessagesScreen";
import AutomationsScreen from "../screens/AutomationsScreen";
import CampaignsScreen from "../screens/CampaignsScreen";
import ContactsScreen from "../screens/ContactsScreen";
import BusinessProfileScreen from "../screens/BusinessProfileScreen";
import LogsScreen from "../screens/LogsScreen";
import { useAppTheme } from "../theme/theme";

import {
  Home,
  Phone,
  MessageSquare,
  Zap,
  Sparkles,
  Users,
  Store,
} from "lucide-react-native";

export type RootTabParamList = {
  Dialer: { dialNumber?: string } | undefined;
  Messages: { composeTo?: string } | undefined;
  Dashboard: undefined;
  Automations: undefined;
  Campaigns: undefined;
  Contacts: undefined;
  Profile: undefined;
  Logs: undefined;
};

const Tab = createBottomTabNavigator<RootTabParamList>();

const TelLinkListener = () => {
  const navigation = useNavigation<any>();

  useEffect(() => {
    const handleTelUrl = (url: string | null) => {
      if (!url) return;
      const lower = url.toLowerCase();
      if (lower.startsWith("tel:")) {
        const raw = decodeURIComponent(url.slice(4));
        const clean = raw.replace(/[^0-9+*#,;]/g, "");
        navigation.navigate("Dialer", { dialNumber: clean });
      } else if (lower.startsWith("sms:") || lower.startsWith("smsto:")) {
        const afterScheme = url.replace(/^smsto?:/i, "").split("?")[0];
        const clean = decodeURIComponent(afterScheme).replace(/[^0-9+]/g, "");
        navigation.navigate("Messages", clean ? { composeTo: clean } : undefined);
      }
    };

    Linking.getInitialURL()
      .then(handleTelUrl)
      .catch(() => {});

    const sub = Linking.addEventListener("url", (event) => {
      handleTelUrl(event.url);
    });

    return () => sub.remove();
  }, [navigation]);

  return null;
};

const TabNavigator = () => {
  const { isDark, colors } = useAppTheme();

  const barBg = colors.bgCanvas;
  const barBorder = colors.border;
  const activeColor = colors.textPrimary;
  const inactiveColor = colors.textMuted;
  const pillBg = isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.08)";
  const pillBorder = isDark ? "rgba(255, 255, 255, 0.45)" : "rgba(0, 0, 0, 0.25)";

  return (
    <>
      <TelLinkListener />
      <Tab.Navigator
        initialRouteName="Dialer"
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarActiveTintColor: activeColor,
          tabBarInactiveTintColor: inactiveColor,
          tabBarAllowFontScaling: false,
          tabBarItemStyle: {
            paddingHorizontal: 0,
          },
          tabBarStyle: {
            backgroundColor: barBg,
            borderTopColor: barBorder,
            borderTopWidth: 1,
            height: Platform.OS === "android" ? 66 : 70,
            paddingBottom: Platform.OS === "android" ? 8 : 12,
            paddingTop: 6,
            elevation: 0,
            shadowOpacity: 0,
          },
          tabBarLabelStyle: {
            fontSize: 9.5,
            fontWeight: "700",
            letterSpacing: 0,
            marginTop: 2,
          },
          tabBarIcon: ({ color, focused }) => {
            const iconSize = 18;
            let iconNode: React.ReactNode = null;
            switch (route.name) {
              case "Dialer":
                iconNode = <Phone color={color} size={iconSize} />;
                break;
              case "Messages":
                iconNode = <MessageSquare color={color} size={iconSize} />;
                break;
              case "Dashboard":
                iconNode = <Home color={color} size={iconSize} />;
                break;
              case "Automations":
                iconNode = <Zap color={color} size={iconSize} />;
                break;
              case "Campaigns":
                iconNode = <Sparkles color={color} size={iconSize} />;
                break;
              case "Contacts":
                iconNode = <Users color={color} size={iconSize} />;
                break;
              case "Profile":
                iconNode = <Store color={color} size={iconSize} />;
                break;
            }
            if (!iconNode) return null;
            return (
              <View
                style={[
                  styles.iconPill,
                  focused && {
                    backgroundColor: pillBg,
                    borderWidth: 1,
                    borderColor: pillBorder,
                  },
                ]}
              >
                {iconNode}
              </View>
            );
          },
        })}
      >
        <Tab.Screen
          name="Dialer"
          component={DialerScreen}
          options={{ tabBarLabel: "Calls" }}
        />
        <Tab.Screen
          name="Messages"
          component={MessagesScreen}
          options={{ tabBarLabel: "Messages" }}
        />
        <Tab.Screen
          name="Dashboard"
          component={DashboardScreen}
          options={{ tabBarLabel: "Home" }}
        />
        <Tab.Screen
          name="Automations"
          component={AutomationsScreen}
          options={{ tabBarLabel: "Auto" }}
        />
        <Tab.Screen
          name="Campaigns"
          component={CampaignsScreen}
          options={{ tabBarLabel: "Bulk" }}
        />
        <Tab.Screen
          name="Contacts"
          component={ContactsScreen}
          options={{ tabBarLabel: "Contacts" }}
        />
        <Tab.Screen
          name="Profile"
          component={BusinessProfileScreen}
          options={{ tabBarLabel: "Biz Card" }}
        />
        <Tab.Screen
          name="Logs"
          component={LogsScreen}
          options={{
            tabBarButton: () => null,
            tabBarItemStyle: { display: "none" },
          }}
        />
      </Tab.Navigator>
    </>
  );
};

const styles = StyleSheet.create({
  iconPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default TabNavigator;
