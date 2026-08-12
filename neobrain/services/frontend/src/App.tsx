import { Suspense, lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";

import { ThemeProvider } from "@/components/theme-provider";
import { BrandProvider } from "@/components/brand-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";

import { StyleGuidePage } from "@/pages/style-guide-page";
import { NotFoundPage } from "@/pages/not-found-page";

// Ленивая загрузка тяжёлых разделов (таблицы/редактор с подсветкой синтаксиса).
const AdminPage = lazy(() =>
  import("@/pages/admin/admin-page").then((m) => ({ default: m.AdminPage })),
);
const IdePage = lazy(() =>
  import("@/pages/ide/ide-page").then((m) => ({ default: m.IdePage })),
);

function RouteFallback() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-background">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <BrandProvider defaultBrand="neobrain">
        <TooltipProvider delayDuration={200}>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<StyleGuidePage />} />
              <Route path="/admin/*" element={<AdminPage />} />
              <Route path="/ide" element={<IdePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <Toaster position="top-right" richColors closeButton />
        </TooltipProvider>
      </BrandProvider>
    </ThemeProvider>
  );
}

export default App;
