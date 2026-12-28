"""System CPU/RAM load monitor with no third-party dependencies.

Reads Linux /proc/stat, /proc/meminfo and cgroup v2 limits, or Windows
GetSystemTimes / GlobalMemoryStatusEx. CPU usage is computed from deltas
between consecutive samples; the first sample takes a short 50 ms baseline.
Tests inject a FakeLoadMonitor instead of touching real system counters.
"""

from __future__ import annotations

import ctypes
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol


@dataclass(frozen=True)
class LoadSnapshot:
    cpu_percent: float
    ram_percent: float


class LoadMonitor(Protocol):
    def sample(self) -> LoadSnapshot: ...


def _clamp_pct(value: float) -> float:
    if value != value or value in (float("inf"), float("-inf")):
        return 100.0
    return max(0.0, min(100.0, float(value)))


class SystemLoadMonitor:
    """Stateful system load reader (host and cgroup v2, whichever is higher)."""

    def __init__(
        self,
        *,
        min_interval_seconds: float = 1.0,
        clock: Callable[[], float] = time.monotonic,
        proc_root: Path = Path("/proc"),
        cgroup_root: Path = Path("/sys/fs/cgroup"),
    ) -> None:
        self._min_interval = min_interval_seconds
        self._clock = clock
        self._proc = proc_root
        self._cgroup = cgroup_root
        self._lock = threading.Lock()
        self._last_sample_at: float | None = None
        self._cached = LoadSnapshot(100.0, 100.0)
        self._prev_cpu: tuple[int, int] | None = None
        self._prev_cgroup_usage: tuple[int, float, float] | None = None
        self._prev_win_times: tuple[int, int, int] | None = None

    def sample(self) -> LoadSnapshot:
        with self._lock:
            now = self._clock()
            if (
                self._last_sample_at is not None
                and now - self._last_sample_at < self._min_interval
            ):
                return self._cached
            snap = LoadSnapshot(
                cpu_percent=_clamp_pct(self._read_cpu_percent()),
                ram_percent=_clamp_pct(self._read_ram_percent()),
            )
            # Reader failures propagate to the caller (AiQueueManager) which
            # fails closed instead of caching a synthetic 0% load.
            self._cached = snap
            self._last_sample_at = self._clock()
            return snap

    # --- CPU ---

    def _read_cpu_percent(self) -> float:
        if sys.platform == "win32":
            host = self._read_windows_cpu_percent()
        else:
            host = self._read_linux_cpu_percent()
        cgroup = self._read_cgroup_cpu_percent()
        return max(host, cgroup) if cgroup is not None else host

    def _read_linux_cpu_percent(self) -> float:
        try:
            first = self._read_proc_stat()
            if self._prev_cpu is None:
                time.sleep(0.05)
                second = self._read_proc_stat()
                self._prev_cpu = second
                first, second_pair = first, second
                return self._cpu_delta(first, second_pair)
            prev = self._prev_cpu
            self._prev_cpu = first
            return self._cpu_delta(prev, first)
        except (OSError, ValueError, IndexError) as exc:
            raise RuntimeError("cpu load read failed") from exc

    def _read_proc_stat(self) -> tuple[int, int]:
        line = (self._proc / "stat").read_text(encoding="ascii").splitlines()[0]
        parts = line.split()
        if not parts or parts[0] != "cpu":
            raise ValueError("unexpected /proc/stat format")
        values = [int(x) for x in parts[1:]]
        total = sum(values)
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        return total, idle

    @staticmethod
    def _cpu_delta(prev: tuple[int, int], cur: tuple[int, int]) -> float:
        total_d = cur[0] - prev[0]
        idle_d = cur[1] - prev[1]
        if total_d <= 0 or idle_d < 0 or idle_d > total_d:
            raise ValueError("invalid cpu counters delta")
        return 100.0 * (1.0 - idle_d / total_d)

    def _read_cgroup_cpu_percent(self) -> float | None:
        cpu_max = self._cgroup / "cpu.max"
        cpu_stat = self._cgroup / "cpu.stat"
        if not cpu_max.is_file() or not cpu_stat.is_file():
            return None
        try:
            quota_raw = cpu_max.read_text(encoding="ascii").strip().split()
            if len(quota_raw) != 2 or quota_raw[0] == "max":
                return None
            quota_us = int(quota_raw[0])
            period_us = int(quota_raw[1])
            if quota_us <= 0 or period_us <= 0:
                return None
            usage_usec = 0
            for row in cpu_stat.read_text(encoding="ascii").splitlines():
                parts = row.split()
                if len(parts) == 2 and parts[0] == "usage_usec":
                    usage_usec = int(parts[1])
                    break
            now = self._clock()
            prev = self._prev_cgroup_usage
            self._prev_cgroup_usage = (usage_usec, now, quota_us / period_us)
            if prev is None:
                return None
            du = usage_usec - prev[0]
            dt = now - prev[1]
            if dt <= 0 or du < 0:
                return None
            cores_quota = prev[2]
            busy_cores = (du / 1_000_000.0) / dt
            return 100.0 * (busy_cores / max(cores_quota, 1e-6))
        except (OSError, ValueError, ZeroDivisionError):
            return None

    def _read_windows_cpu_percent(self) -> float:
        try:
            cur = self._win_cpu_tuple()
            if self._prev_win_times is None:
                time.sleep(0.05)
                prev = cur
                cur = self._win_cpu_tuple()
            else:
                prev = self._prev_win_times
            self._prev_win_times = cur
            total = (cur[1] - prev[1]) + (cur[2] - prev[2])
            idled = cur[0] - prev[0]
            if total <= 0 or idled < 0 or idled > total:
                raise ValueError("invalid windows cpu counters delta")
            return 100.0 * (1.0 - idled / total)
        except (OSError, ValueError) as exc:
            raise RuntimeError("windows cpu load read failed") from exc

    @staticmethod
    def _win_cpu_tuple() -> tuple[int, int, int]:
        return (
            _filetime_now("idle"),
            _filetime_now("kernel"),
            _filetime_now("user"),
        )

    # --- RAM ---

    def _read_ram_percent(self) -> float:
        host = self._read_windows_ram_percent() if sys.platform == "win32" else self._read_linux_ram_percent()
        cgroup = self._read_cgroup_ram_percent()
        return max(host, cgroup) if cgroup is not None else host

    def _read_linux_ram_percent(self) -> float:
        try:
            info: dict[str, int] = {}
            for line in (self._proc / "meminfo").read_text(encoding="ascii").splitlines():
                parts = line.split()
                if len(parts) >= 2 and parts[0] in ("MemTotal:", "MemAvailable:"):
                    info[parts[0][:-1]] = int(parts[1])
            total = info.get("MemTotal", 0)
            avail = info.get("MemAvailable", 0)
            if total <= 0 or avail < 0 or avail > total:
                raise ValueError("invalid meminfo values")
            return 100.0 * (1.0 - avail / total)
        except (OSError, ValueError) as exc:
            raise RuntimeError("linux ram load read failed") from exc

    def _read_cgroup_ram_percent(self) -> float | None:
        cur_p = self._cgroup / "memory.current"
        max_p = self._cgroup / "memory.max"
        if not cur_p.is_file() or not max_p.is_file():
            return None
        try:
            raw_max = max_p.read_text(encoding="ascii").strip()
            if raw_max == "max":
                return None
            limit = int(raw_max)
            current = int(cur_p.read_text(encoding="ascii").strip())
            if limit <= 0:
                return None
            return 100.0 * current / limit
        except (OSError, ValueError):
            return None

    def _read_windows_ram_percent(self) -> float:
        try:
            return float(_global_memory_status_ex())
        except (OSError, ValueError) as exc:
            raise RuntimeError("windows ram load read failed") from exc


def _filetime_now(kind: str) -> int:
    idle = ctypes.c_uint64()
    kernel = ctypes.c_uint64()
    user = ctypes.c_uint64()
    if not ctypes.windll.kernel32.GetSystemTimes(  # type: ignore[attr-defined]
        ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
    ):
        raise OSError("GetSystemTimes failed")
    value = {"idle": idle.value, "kernel": kernel.value, "user": user.value}[kind]
    return int(value)


def _global_memory_status_ex() -> float:
    class MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    stat = MEMORYSTATUSEX()
    stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):  # type: ignore[attr-defined]
        raise OSError("GlobalMemoryStatusEx failed")
    return float(stat.dwMemoryLoad)
