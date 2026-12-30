package dev.huginn;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebChromeClient;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
        name = "MediaDevices",
        permissions = {
                @Permission(alias = MediaDevicesPlugin.MICROPHONE, strings = {Manifest.permission.RECORD_AUDIO}),
                @Permission(alias = MediaDevicesPlugin.CAMERA, strings = {Manifest.permission.CAMERA})
        }
)
public class MediaDevicesPlugin extends Plugin {
    public static final String MICROPHONE = "microphone";
    public static final String CAMERA = "camera";

    private static final String EVENT_AUDIO_ROUTES_CHANGED = "audioRoutesChanged";
    private static final String EVENT_AUDIO_ROUTE_CHANGED = "audioRouteChanged";
    private static final String PERMISSION_PREFERENCES = "media_device_permission_prefs";
    private static final String ROUTE_PREFERENCES = "audio_route_preferences";
    private static final String PREFERRED_ROUTE = "preferred_route";
    private static final String BUILT_IN_ROUTE = "built_in_route";
    private static final String TAG = MediaDevicesPlugin.class.getSimpleName();

    public enum MediaPermissionState {
        GRANTED,
        PROMPT,
        DENIED_ONCE,
        DENIED
    }

    private AudioManager audioManager;
    private SharedPreferences routePreferences;
    private AudioDeviceCallback audioDeviceCallback;
    private AudioManager.OnCommunicationDeviceChangedListener communicationDeviceChangedListener;
    private boolean communicationStarted;
    private int previousAudioMode = AudioManager.MODE_NORMAL;
    private String selectedRouteId;

    @Override
    public void load() {
        audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        routePreferences = getContext().getSharedPreferences(ROUTE_PREFERENCES, Context.MODE_PRIVATE);
        registerAudioRouteListeners();
    }

    @Override
    protected void handleOnDestroy() {
        unregisterAudioRouteListeners();
        stopCommunicationInternal();
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        resolvePermissionStatus(call);
    }

    @PluginMethod
    public void checkOrRequestPermissions(PluginCall call) {
        boolean requestMicrophone = call.getBoolean(MICROPHONE, true);
        boolean requestCamera = call.getBoolean(CAMERA, true);

        List<String> aliases = new ArrayList<>();
        List<String> permissions = new ArrayList<>();

        if (requestMicrophone && shouldRequestPermission(Manifest.permission.RECORD_AUDIO)) {
            aliases.add(MICROPHONE);
            permissions.add(Manifest.permission.RECORD_AUDIO);
        }
        if (requestCamera && shouldRequestPermission(Manifest.permission.CAMERA)) {
            aliases.add(CAMERA);
            permissions.add(Manifest.permission.CAMERA);
        }

        if (aliases.isEmpty()) {
            resolvePermissionStatus(call);
            return;
        }

        markAskedBefore(permissions.toArray(new String[0]));
        requestPermissionForAliases(aliases.toArray(new String[0]), call, "onMediaDevicePermissionResult");
    }

    @PermissionCallback
    private void onMediaDevicePermissionResult(PluginCall call) {
        resolvePermissionStatus(call);
    }

    @PluginMethod
    public void getAudioRoutes(PluginCall call) {
        call.resolve(buildAudioRouteState());
    }

    @PluginMethod
    public void startCommunication(PluginCall call) {
        startCommunicationInternal();
        call.resolve(buildAudioRouteState());
    }

    @PluginMethod
    public void stopCommunication(PluginCall call) {
        stopCommunicationInternal();
        JSObject result = buildAudioRouteState();
        result.put("accepted", true);
        call.resolve(result);
    }

    @PluginMethod
    public void setAudioRoute(PluginCall call) {
        String routeId = call.getString("routeId");
        if (routeId == null || routeId.isEmpty()) {
            call.reject("routeId is required");
            return;
        }

        AudioDeviceInfo route = findRouteInList(getAvailableAudioRoutes(), routeId);
        if (route == null) {
            call.reject("The requested audio route is no longer available", "audio_route_unavailable");
            return;
        }

        if (communicationStarted && !applyAudioRoute(route)) {
            call.reject("Android rejected the requested audio route", "audio_route_rejected");
            return;
        }

        String type = getRouteType(route.getType());
        SharedPreferences.Editor editor = routePreferences.edit().putString(PREFERRED_ROUTE, type);
        if (type.equals("speaker") || type.equals("earpiece")) {
            editor.putString(BUILT_IN_ROUTE, type);
        }
        editor.apply();
        selectedRouteId = routeId;

        JSObject result = buildAudioRouteState();
        result.put("accepted", true);
        call.resolve(result);
        notifyListeners(EVENT_AUDIO_ROUTE_CHANGED, result);
    }

    private void resolvePermissionStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put(MICROPHONE, buildPermissionState(Manifest.permission.RECORD_AUDIO));
        result.put(CAMERA, buildPermissionState(Manifest.permission.CAMERA));
        call.resolve(result);
    }

    private JSObject buildPermissionState(String permission) {
        MediaPermissionState state = getMediaPermissionState(permission);
        JSObject result = new JSObject();
        result.put("status", state.name().toLowerCase());
        result.put("settingsRequired", state == MediaPermissionState.DENIED);
        return result;
    }

    private MediaPermissionState getMediaPermissionState(String permission) {
        if (ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED) {
            return MediaPermissionState.GRANTED;
        }

        if (isPermissionPermanentlyDenied(permission)) {
            return MediaPermissionState.DENIED;
        }

        if (ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), permission)) {
            return MediaPermissionState.DENIED_ONCE;
        }

        return MediaPermissionState.PROMPT;
    }

    private boolean shouldRequestPermission(String permission) {
        MediaPermissionState state = getMediaPermissionState(permission);
        return state == MediaPermissionState.PROMPT || state == MediaPermissionState.DENIED_ONCE;
    }

    private boolean isPermissionPermanentlyDenied(String permission) {
        boolean denied = ContextCompat.checkSelfPermission(getContext(), permission) != PackageManager.PERMISSION_GRANTED;
        boolean shouldShow = ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), permission);
        boolean hasAsked = hasAskedBefore(permission);

        Log.d(TAG, String.format(
                "permission=%s denied=%b shouldShow=%b hasAskedBefore=%b",
                permission,
                denied,
                shouldShow,
                hasAsked
        ));

        return denied && !shouldShow && hasAsked;
    }

    private boolean hasAskedBefore(String permission) {
        SharedPreferences preferences = getContext().getSharedPreferences(PERMISSION_PREFERENCES, Context.MODE_PRIVATE);
        return preferences.getBoolean("asked_" + permission, false);
    }

    private void markAskedBefore(String... permissions) {
        SharedPreferences.Editor editor = getContext()
                .getSharedPreferences(PERMISSION_PREFERENCES, Context.MODE_PRIVATE)
                .edit();
        for (String permission : permissions) {
            editor.putBoolean("asked_" + permission, true);
        }
        editor.apply();
    }

    private void startCommunicationInternal() {
        if (audioManager == null || communicationStarted) return;

        previousAudioMode = audioManager.getMode();
        audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
        communicationStarted = true;
        applyPreferredAudioRoute(null);
    }

    private void stopCommunicationInternal() {
        if (audioManager == null || !communicationStarted) return;

        resetAudioRouteInternal();
        audioManager.setMode(previousAudioMode);
        communicationStarted = false;
    }

    private void resetAudioRouteInternal() {
        if (audioManager == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice();
        } else {
            audioManager.stopBluetoothSco();
            audioManager.setBluetoothScoOn(false);
            audioManager.setSpeakerphoneOn(false);
        }
        selectedRouteId = null;
    }

    private boolean applyAudioRoute(AudioDeviceInfo route) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return audioManager.setCommunicationDevice(route);
        }

        int type = route.getType();
        if (getRouteType(type).equals("bluetooth")) {
            audioManager.setSpeakerphoneOn(false);
            audioManager.startBluetoothSco();
            audioManager.setBluetoothScoOn(true);
            return true;
        }

        audioManager.stopBluetoothSco();
        audioManager.setBluetoothScoOn(false);
        audioManager.setSpeakerphoneOn(type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
        return true;
    }

    private void applyPreferredAudioRoute(String currentRouteId) {
        if (!communicationStarted) return;

        AudioDeviceInfo route = resolveAudioRoute(getAvailableAudioRoutes());
        if (route == null) {
            selectedRouteId = null;
            return;
        }

        if (getRouteId(route).equals(currentRouteId) || applyAudioRoute(route)) {
            selectedRouteId = getRouteId(route);
        } else {
            Log.w(TAG, "Android rejected the preferred audio route");
        }
    }

    private AudioDeviceInfo resolveAudioRoute(List<AudioDeviceInfo> routes) {
        String builtIn = routePreferences.getString(BUILT_IN_ROUTE, "speaker");
        String preferred = routePreferences.getString(PREFERRED_ROUTE, builtIn);

        // Keep the exact device while connected, but only remember its type across calls.
        AudioDeviceInfo selected = findRouteInList(routes, selectedRouteId);
        if (selected != null && getRouteType(selected.getType()).equals(preferred)) return selected;

        AudioDeviceInfo preferredRoute = findFirstRouteOfType(routes, preferred);
        if (preferredRoute != null) return preferredRoute;

        AudioDeviceInfo fallback = findFirstRouteOfType(routes, builtIn);
        if (fallback != null) return fallback;

        AudioDeviceInfo otherBuiltIn = findFirstRouteOfType(routes, builtIn.equals("speaker") ? "earpiece" : "speaker");
        if (otherBuiltIn != null) return otherBuiltIn;
        return routes.isEmpty() ? null : routes.get(0);
    }

    private List<AudioDeviceInfo> getAvailableAudioRoutes() {
        if (audioManager == null) return new ArrayList<>();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return audioManager.getAvailableCommunicationDevices();
        }

        List<AudioDeviceInfo> routes = new ArrayList<>();
        for (AudioDeviceInfo device : audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            if (isLegacyCommunicationRoute(device.getType())) routes.add(device);
        }
        return routes;
    }

    private JSObject buildAudioRouteState() {
        List<AudioDeviceInfo> availableRoutes = getAvailableAudioRoutes();
        AudioDeviceInfo activeRoute = getActiveAudioRoute(availableRoutes);
        AudioDeviceInfo selectedRoute = resolveAudioRoute(availableRoutes);
        String activeRouteId = activeRoute == null ? null : getRouteId(activeRoute);

        JSArray routes = new JSArray();
        for (AudioDeviceInfo route : availableRoutes) {
            routes.put(buildAudioRoute(route, getRouteId(route).equals(activeRouteId)));
        }

        JSObject result = new JSObject();
        result.put("routes", routes);
        result.put("activeRouteId", activeRouteId == null ? JSObject.NULL : activeRouteId);
        result.put("selectedRouteId", selectedRoute == null ? JSObject.NULL : getRouteId(selectedRoute));
        result.put("managesAudioRoutes", true);
        result.put("communicationStarted", communicationStarted);
        result.put("supportsIndividualRoutes", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S);
        return result;
    }

    private JSObject buildAudioRoute(AudioDeviceInfo route, boolean active) {
        JSObject result = new JSObject();
        result.put("id", getRouteId(route));
        result.put("name", getRouteName(route));
        result.put("type", getRouteType(route.getType()));
        result.put("active", active);
        return result;
    }

    private AudioDeviceInfo getActiveAudioRoute(List<AudioDeviceInfo> availableRoutes) {
        if (audioManager == null) return null;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return audioManager.getCommunicationDevice();
        }

        if (communicationStarted && selectedRouteId != null) {
            AudioDeviceInfo selected = findRouteInList(availableRoutes, selectedRouteId);
            if (selected != null) return selected;
        }

        @SuppressWarnings("deprecation")
        boolean speakerphoneOn = audioManager.isSpeakerphoneOn();
        if (speakerphoneOn)
            return findFirstRouteOfType(availableRoutes, "speaker");

        @SuppressWarnings("deprecation")
        boolean bluetoothScoOn = audioManager.isBluetoothScoOn();
        if (bluetoothScoOn) return findFirstRouteOfType(availableRoutes, "bluetooth");

        AudioDeviceInfo external = findFirstExternalRoute(availableRoutes);
        if (external != null) return external;

        return findFirstRouteOfType(availableRoutes, "earpiece");
    }

    private AudioDeviceInfo findRouteInList(List<AudioDeviceInfo> routes, String routeId) {
        for (AudioDeviceInfo route : routes) {
            if (getRouteId(route).equals(routeId)) return route;
        }
        return null;
    }

    private AudioDeviceInfo findFirstRouteOfType(List<AudioDeviceInfo> routes, String type) {
        for (AudioDeviceInfo route : routes) {
            if (getRouteType(route.getType()).equals(type)) return route;
        }
        return null;
    }

    private AudioDeviceInfo findFirstExternalRoute(List<AudioDeviceInfo> routes) {
        for (AudioDeviceInfo route : routes) {
            int type = route.getType();
            if (type != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE && type != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                return route;
            }
        }
        return null;
    }

    private String getRouteId(AudioDeviceInfo route) {
        return Integer.toString(route.getId());
    }

    private String getRouteName(AudioDeviceInfo route) {
        switch (route.getType()) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE:
                return "Phone";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "Speaker";
            default:
                String productName = route.getProductName().toString().trim();
                return productName.isEmpty() ? getRouteType(route.getType()) : productName;
        }
    }

    private String getRouteType(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE:
                return "earpiece";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "speaker";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
                return "wired";
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                return "bluetooth";
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
                return "usb";
            case AudioDeviceInfo.TYPE_HEARING_AID:
                return "hearing_aid";
            case AudioDeviceInfo.TYPE_HDMI:
            case AudioDeviceInfo.TYPE_HDMI_ARC:
                return "hdmi";
            default:
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER) {
                        return "bluetooth";
                    }
                    if (type == AudioDeviceInfo.TYPE_HDMI_EARC) return "hdmi";
                }
                return "other";
        }
    }

    private boolean isLegacyCommunicationRoute(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE:
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_HEARING_AID:
                return true;
            default:
                return false;
        }
    }

    private void registerAudioRouteListeners() {
        if (audioManager == null) return;

        audioDeviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                execute(MediaDevicesPlugin.this::notifyAudioRoutesChanged);
            }

            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                execute(MediaDevicesPlugin.this::notifyAudioRoutesChanged);
            }
        };
        audioManager.registerAudioDeviceCallback(audioDeviceCallback, new Handler(Looper.getMainLooper()));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            communicationDeviceChangedListener = device -> {
                applyPreferredAudioRoute(device == null ? null : getRouteId(device));
                notifyListeners(EVENT_AUDIO_ROUTE_CHANGED, buildAudioRouteState());
            };
            audioManager.addOnCommunicationDeviceChangedListener(
                    this::execute,
                    communicationDeviceChangedListener
            );
        }
    }

    private void unregisterAudioRouteListeners() {
        if (audioManager == null) return;

        if (audioDeviceCallback != null) {
            audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            audioDeviceCallback = null;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && communicationDeviceChangedListener != null) {
            audioManager.removeOnCommunicationDeviceChangedListener(communicationDeviceChangedListener);
            communicationDeviceChangedListener = null;
        }
    }

    private void notifyAudioRoutesChanged() {
        applyPreferredAudioRoute(selectedRouteId);
        JSObject state = buildAudioRouteState();
        notifyListeners(EVENT_AUDIO_ROUTES_CHANGED, state);
        notifyListeners(EVENT_AUDIO_ROUTE_CHANGED, state);
    }
}
