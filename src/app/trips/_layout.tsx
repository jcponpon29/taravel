import { Stack } from 'expo-router';

export default function TripsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="create" />
      <Stack.Screen name="[tripId]/index" />
      <Stack.Screen name="[tripId]/edit" />
    </Stack>
  );
}
