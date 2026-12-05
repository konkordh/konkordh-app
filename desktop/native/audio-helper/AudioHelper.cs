// Konkord: lists the programs playing audio (Windows audio sessions), with the
// process id and the current peak level, and finds the process behind a window.
//
// Built with the C# compiler that ships with Windows (.NET Framework 4):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /optimize
//     /target:exe /out:konkord-audio-helper.exe AudioHelper.cs
//
// Protocol: one command per line on stdin, one JSON line per answer on stdout.
//   sessions        -> [{"pid":1234,"name":"chrome","exe":"C:\\...\\chrome.exe","active":true,"peak":0.12,"parents":[1000,4]}, ...]
//   window <hwnd>   -> {"pid":1234,"name":"chrome"}
//   label <pid> <name> -> {"labelled":1}   (the name Windows' volume mixer
//                      shows for that process' audio sessions)
//   merge <pid> <app pid> <name> -> {"merged":1,"labelled":0,"volume":0.5,"muted":false}
//                      (the capture joins the app's entry in the mixer;
//                      volume = its session volume on the default device)
//   quit
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Konkord
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorComObject { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int Item(int index, out IMMDevice device);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object instance);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid context);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute(bool mute, ref Guid context);
        [PreserveSig] int GetMute(out bool mute);
    }

    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(IntPtr sessionGuid, int flags, out IntPtr sessionControl);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr sessionGuid, int flags, out IntPtr volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }

    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session);
    }

    [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        // IAudioSessionControl
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid context);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int SetIconPath(IntPtr a, IntPtr b);
        [PreserveSig] int GetGroupingParam(out Guid param);
        [PreserveSig] int SetGroupingParam(ref Guid param, ref Guid context);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr a);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr a);
        // IAudioSessionControl2
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
        [PreserveSig] int SetDuckingPreference(bool optOut);
    }

    [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioMeterInformation
    {
        [PreserveSig] int GetPeakValue(out float peak);
    }

    static class Program
    {
        const int eRender = 0;
        const int DEVICE_STATE_ACTIVE = 1;
        const int CLSCTX_ALL = 23;
        const int AudioSessionStateActive = 1;

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PROCESSENTRY32W
        {
            public uint dwSize;
            public uint cntUsage;
            public uint th32ProcessID;
            public IntPtr th32DefaultHeapID;
            public uint th32ModuleID;
            public uint cntThreads;
            public uint th32ParentProcessID;
            public int pcPriClassBase;
            public uint dwFlags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
        }

        const uint TH32CS_SNAPPROCESS = 2;

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool Process32FirstW(IntPtr snapshot, ref PROCESSENTRY32W entry);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool Process32NextW(IntPtr snapshot, ref PROCESSENTRY32W entry);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr handle);

        // process id -> parent process id, for every running process
        static Dictionary<uint, uint> ParentMap()
        {
            var map = new Dictionary<uint, uint>();
            var snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1)) return map;
            try
            {
                var entry = new PROCESSENTRY32W();
                entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (Process32FirstW(snapshot, ref entry))
                {
                    do { map[entry.th32ProcessID] = entry.th32ParentProcessID; }
                    while (Process32NextW(snapshot, ref entry));
                }
            }
            finally { CloseHandle(snapshot); }
            return map;
        }

        static DateTime? StartTime(uint pid)
        {
            try { return Process.GetProcessById((int)pid).StartTime; } catch { return null; }
        }

        // parent, grandparent... of a process. A capture of a program includes the
        // programs it started (a launcher and its game), so the page needs this to
        // avoid sending the same sound twice. Stops where a "parent" started after
        // its child (the real parent is gone and its id was reused).
        static List<uint> Ancestors(uint pid, Dictionary<uint, uint> parents)
        {
            var list = new List<uint>();
            var childStart = StartTime(pid);
            var current = pid;
            for (int depth = 0; depth < 16; depth++)
            {
                uint parent;
                if (!parents.TryGetValue(current, out parent) || parent == 0 || parent == current || list.Contains(parent)) break;
                var parentStart = StartTime(parent);
                if (childStart.HasValue && parentStart.HasValue && parentStart.Value > childStart.Value) break;
                list.Add(parent);
                current = parent;
                childStart = parentStart;
            }
            return list;
        }

        static string Json(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder("\"");
            foreach (var c in s)
            {
                if (c == '"' || c == '\\') sb.Append('\\').Append(c);
                else if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
                else sb.Append(c);
            }
            return sb.Append('"').ToString();
        }

        class Entry { public uint Pid; public string Name; public string Exe; public bool Active; public float Peak; }

        static string Sessions()
        {
            // one entry per process, over every active output device
            var byPid = new Dictionary<uint, Entry>();
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDeviceCollection devices;
            if (enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, out devices) != 0) return "[]";
            int deviceCount;
            devices.GetCount(out deviceCount);
            var managerIid = typeof(IAudioSessionManager2).GUID;
            for (int d = 0; d < deviceCount; d++)
            {
                IMMDevice device;
                if (devices.Item(d, out device) != 0) continue;
                object managerObject;
                if (device.Activate(ref managerIid, CLSCTX_ALL, IntPtr.Zero, out managerObject) != 0) continue;
                var manager = (IAudioSessionManager2)managerObject;
                IAudioSessionEnumerator sessions;
                if (manager.GetSessionEnumerator(out sessions) != 0) continue;
                int count;
                sessions.GetCount(out count);
                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl2 session;
                    if (sessions.GetSession(i, out session) != 0) continue;
                    if (session.IsSystemSoundsSession() == 0) continue; // S_OK = system sounds
                    uint pid;
                    if (session.GetProcessId(out pid) != 0 || pid == 0) continue;
                    int state;
                    session.GetState(out state);
                    float peak = 0;
                    var meter = session as IAudioMeterInformation;
                    if (meter != null) meter.GetPeakValue(out peak);

                    Entry entry;
                    if (!byPid.TryGetValue(pid, out entry))
                    {
                        entry = new Entry { Pid = pid };
                        try
                        {
                            var process = Process.GetProcessById((int)pid);
                            entry.Name = process.ProcessName;
                            try { entry.Exe = process.MainModule.FileName; } catch { }
                        }
                        catch { continue; } // the process is gone
                        byPid[pid] = entry;
                    }
                    entry.Active |= state == AudioSessionStateActive;
                    entry.Peak = Math.Max(entry.Peak, peak);
                }
            }

            var parents = ParentMap();
            var sb = new StringBuilder("[");
            var first = true;
            foreach (var e in byPid.Values)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.AppendFormat("{{\"pid\":{0},\"name\":{1},\"exe\":{2},\"active\":{3},\"peak\":{4},\"parents\":[{5}]}}",
                    e.Pid, Json(e.Name), Json(e.Exe), e.Active ? "true" : "false",
                    e.Peak.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture),
                    string.Join(",", Ancestors(e.Pid, parents)));
            }
            return sb.Append(']').ToString();
        }

        // Konkord: the app's capture of other programs' sound shows up in
        // Windows' volume mixer as a second "Konkordh": it gets a name of its own
        static string Label(uint wanted, string name)
        {
            int labelled = 0;
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDeviceCollection devices;
            if (enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, out devices) != 0) return "{\"labelled\":0}";
            int deviceCount;
            devices.GetCount(out deviceCount);
            var managerIid = typeof(IAudioSessionManager2).GUID;
            for (int d = 0; d < deviceCount; d++)
            {
                IMMDevice device;
                if (devices.Item(d, out device) != 0) continue;
                object managerObject;
                if (device.Activate(ref managerIid, CLSCTX_ALL, IntPtr.Zero, out managerObject) != 0) continue;
                IAudioSessionEnumerator sessions;
                if (((IAudioSessionManager2)managerObject).GetSessionEnumerator(out sessions) != 0) continue;
                int count;
                sessions.GetCount(out count);
                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl2 session;
                    if (sessions.GetSession(i, out session) != 0) continue;
                    uint pid;
                    if (session.GetProcessId(out pid) != 0 || pid != wanted) continue;
                    var context = Guid.Empty;
                    if (session.SetDisplayName(name, ref context) == 0) labelled++;
                }
            }
            return "{\"labelled\":" + labelled + "}";
        }

        // Konkord: the capture's
        // audio sessions join the group of the app's own session on the same
        // device (Windows' volume mixer shows one entry per group, measured on
        // its classic mixer), taking its name and volume; with no session of
        // the app there yet, or the app muted, they keep a name of their own
        // and are never muted (a muted session captures silence). The mixer's slider
        // then moves both, and the capture's session volume scales what is
        // captured (measured: 0.2 gave a fifth of the sound): the answer tells
        // that volume on the default device, for the capture to undo it (the
        // stream's sound doesn't follow the mixer)
        // the group the captures go to while the app is muted
        static Guid splitGroup = Guid.NewGuid();

        static string Merge(uint worker, uint appPid, string label)
        {
            int merged = 0, labelled = 0;
            float volume = 1;
            bool muted = false, found = false, onDefault = false;
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            string defaultId = null;
            IMMDevice defaultDevice;
            if (enumerator.GetDefaultAudioEndpoint(eRender, 0, out defaultDevice) == 0) defaultDevice.GetId(out defaultId);
            IMMDeviceCollection devices;
            if (enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, out devices) != 0) return "{\"error\":\"no devices\"}";
            int deviceCount;
            devices.GetCount(out deviceCount);
            var managerIid = typeof(IAudioSessionManager2).GUID;
            Dictionary<uint, uint> parents = null;
            var ours = new Dictionary<uint, bool>();
            for (int d = 0; d < deviceCount; d++)
            {
                IMMDevice device;
                if (devices.Item(d, out device) != 0) continue;
                string deviceId;
                device.GetId(out deviceId);
                object managerObject;
                if (device.Activate(ref managerIid, CLSCTX_ALL, IntPtr.Zero, out managerObject) != 0) continue;
                IAudioSessionEnumerator sessions;
                if (((IAudioSessionManager2)managerObject).GetSessionEnumerator(out sessions) != 0) continue;
                int count;
                sessions.GetCount(out count);
                var captures = new List<IAudioSessionControl2>();
                IAudioSessionControl2 app = null;
                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl2 session;
                    if (sessions.GetSession(i, out session) != 0) continue;
                    uint pid;
                    if (session.GetProcessId(out pid) != 0 || pid == 0) continue;
                    if (pid == worker) { captures.Add(session); continue; }
                    if (app != null) continue;
                    bool mine;
                    if (!ours.TryGetValue(pid, out mine))
                    {
                        // (only the app's own processes: its audio service is
                        // a child of it; a browser it opened is further down)
                        if (parents == null) parents = ParentMap();
                        uint parent;
                        mine = pid == appPid || (parents.TryGetValue(pid, out parent) && parent == appPid);
                        ours[pid] = mine;
                    }
                    if (mine) app = session;
                }
                var context = Guid.Empty;
                bool appMuted = false;
                if (app != null) ((ISimpleAudioVolume)app).GetMute(out appMuted);
                foreach (var capture in captures)
                {
                    Guid current;
                    capture.GetGroupingParam(out current);
                    if (app != null && !appMuted)
                    {
                        Guid group;
                        app.GetGroupingParam(out group);
                        if (current != group)
                        {
                            string name;
                            if (app.GetDisplayName(out name) != 0 || name == null) name = "";
                            capture.SetDisplayName(name, ref context);
                            var from = (ISimpleAudioVolume)app;
                            var to = (ISimpleAudioVolume)capture;
                            float level;
                            if (from.GetMasterVolume(out level) == 0) to.SetMasterVolume(level, ref context);
                            capture.SetGroupingParam(ref group, ref context);
                        }
                        // (never muted, also in the group: a mixer that shows
                        // each session, as Windows 11's, could mute it alone)
                        ((ISimpleAudioVolume)capture).SetMute(false, ref context);
                        merged++;
                    }
                    else
                    {
                        if (app != null)
                        {
                            Guid group;
                            app.GetGroupingParam(out group);
                            // (one group of its own for all the captures: one entry)
                            if (current == group) capture.SetGroupingParam(ref splitGroup, ref context);
                        }
                        ((ISimpleAudioVolume)capture).SetMute(false, ref context);
                        if (capture.SetDisplayName(label, ref context) == 0) labelled++;
                    }
                    bool isDefault = deviceId == defaultId;
                    if (!onDefault && (isDefault || !found))
                    {
                        var own = (ISimpleAudioVolume)capture;
                        float level;
                        bool mute;
                        if (own.GetMasterVolume(out level) == 0 && own.GetMute(out mute) == 0)
                        {
                            volume = level;
                            muted = mute;
                            found = true;
                            onDefault = isDefault;
                        }
                    }
                }
            }
            return "{\"merged\":" + merged + ",\"labelled\":" + labelled +
                (found ? ",\"volume\":" + volume.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture) : "") +
                ",\"muted\":" + (muted ? "true" : "false") + "}";
        }

        [STAThread]
        static int Main()
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                line = line.Trim();
                try
                {
                    if (line == "sessions")
                    {
                        Console.WriteLine(Sessions());
                    }
                    else if (line.StartsWith("window "))
                    {
                        long hwnd = long.Parse(line.Substring(7));
                        uint pid;
                        GetWindowThreadProcessId(new IntPtr(hwnd), out pid);
                        string name = null;
                        try { if (pid != 0) name = Process.GetProcessById((int)pid).ProcessName; } catch { }
                        Console.WriteLine("{\"pid\":" + pid + ",\"name\":" + Json(name) + "}");
                    }
                    else if (line.StartsWith("label "))
                    {
                        var rest = line.Substring(6).Trim();
                        var space = rest.IndexOf(' ');
                        if (space < 1) throw new ArgumentException("label <pid> <name>");
                        var name = rest.Substring(space + 1).Trim();
                        if (name.Length == 0 || name.Length > 64) throw new ArgumentException("name");
                        Console.WriteLine(Label(uint.Parse(rest.Substring(0, space)), name));
                    }
                    else if (line.StartsWith("merge "))
                    {
                        // merge <capture pid> <app pid> <name while not merged>
                        var parts = line.Substring(6).Trim().Split(new[] { ' ' }, 3);
                        if (parts.Length < 3) throw new ArgumentException("merge <pid> <app pid> <name>");
                        var name = parts[2].Trim();
                        if (name.Length == 0 || name.Length > 64) throw new ArgumentException("name");
                        Console.WriteLine(Merge(uint.Parse(parts[0]), uint.Parse(parts[1]), name));
                    }
                    else if (line == "quit")
                    {
                        return 0;
                    }
                    else
                    {
                        Console.WriteLine("{\"error\":\"unknown command\"}");
                    }
                }
                catch (Exception error)
                {
                    Console.WriteLine("{\"error\":" + Json(error.Message) + "}");
                }
                Console.Out.Flush();
            }
            return 0;
        }
    }
}
