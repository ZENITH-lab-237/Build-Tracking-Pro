#include <flutter/dart_project.h>
#include <flutter/flutter_view_controller.h>
#include <windows.h>

#include "flutter_window.h"
#include "utils.h"

// Build Tracking Pro pour Windows : une seule fenêtre à la fois (une deuxième ouverture remet la première devant).
int APIENTRY wWinMain(_In_ HINSTANCE instance, _In_opt_ HINSTANCE prev,
                      _In_ wchar_t *command_line, _In_ int show_command) {
  // Sécurité : une DLL n'est jamais cherchée dans le dossier courant (protège contre une DLL piégée
  // posée à côté d'un document) ; le dossier de l'application est toujours consulté en premier.
  // ⚠️ Ne PAS utiliser SetDefaultDllDirectories : Dart charge le cœur C avec
  // LOAD_WITH_ALTERED_SEARCH_PATH, et Windows refuse alors ce chargement (erreur 87).
  ::SetDllDirectoryW(L"");
  ::SetSearchPathMode(BASE_SEARCH_PATH_ENABLE_SAFE_SEARCHMODE | BASE_SEARCH_PATH_PERMANENT);
  HANDLE verrou = ::CreateMutexW(nullptr, TRUE, L"Local\\BuildTrackingPro.Instance");
  if (verrou != nullptr && ::GetLastError() == ERROR_ALREADY_EXISTS) {
    HWND existante = ::FindWindowW(L"FLUTTER_RUNNER_WIN32_WINDOW", L"Build Tracking Pro");
    if (existante) { ::ShowWindow(existante, SW_RESTORE); ::SetForegroundWindow(existante); }
    return EXIT_SUCCESS;
  }

  // Attach to console when present (e.g., 'flutter run') or create a
  // new console when running with a debugger.
  if (!::AttachConsole(ATTACH_PARENT_PROCESS) && ::IsDebuggerPresent()) {
    CreateAndAttachConsole();
  }

  // Initialize COM, so that it is available for use in the library and/or
  // plugins.
  ::CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  flutter::DartProject project(L"data");

  std::vector<std::string> command_line_arguments =
      GetCommandLineArguments();

  project.set_dart_entrypoint_arguments(std::move(command_line_arguments));

  FlutterWindow window(project);
  Win32Window::Point origin(10, 10);
  Win32Window::Size size(1360, 860);
  if (!window.Create(L"Build Tracking Pro", origin, size)) {
    return EXIT_FAILURE;
  }
  window.SetQuitOnClose(true);

  ::MSG msg;
  while (::GetMessage(&msg, nullptr, 0, 0)) {
    ::TranslateMessage(&msg);
    ::DispatchMessage(&msg);
  }

  ::CoUninitialize();
  return EXIT_SUCCESS;
}
