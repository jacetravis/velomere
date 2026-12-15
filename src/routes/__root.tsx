import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { AppProviders } from "@/components/providers";
import "@/lib/repair-fetch";
import appCss from "../styles.css?url";

const APP_NAME = "The Threshold of Solace";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, interactive-widget=resizes-content" },
      { title: APP_NAME },
      {
        name: "description",
        content: "The Threshold of Solace — draw a card, learn its meaning, keep a journal.",
      },
      { name: "theme-color", content: "#070605" },
      { name: "color-scheme", content: "only dark" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      { rel: "preload", as: "image", href: "/backs/fresh.jpg", fetchPriority: "high" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Figtree:ital,wght@0,400;0,500;0,600;1,400&display=swap",
      },
    ],
  }),
  component: () => (
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <AppProviders>
            <Outlet />
          </AppProviders>
        </AuthProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: "(function(){var start=Date.now();function line(text,size,gap){var p=document.createElement('p');p.textContent=text;p.style.margin='0 0 '+gap+'px';p.style.fontSize=size+'px';return p;}function check(){var mark=document.querySelector('[data-startup-emblem]');if(!mark)return;if(document.querySelector('[data-app-shell]'))return;if(Date.now()-start<15000){setTimeout(check,1000);return;}var hold=document.createElement('div');hold.style.cssText='min-height:100dvh;display:grid;place-items:center;background:#070605;color:#f6f1e8;text-align:center;padding:24px;font-family:system-ui';var box=document.createElement('div');var title=line('This table is still opening.',22,8);var detail=line('Nothing was reset.',14,16);detail.style.opacity='.72';var button=document.createElement('button');button.type='button';button.textContent='Reload';button.style.cssText='height:44px;padding:0 16px;border:0;border-radius:12px;background:#f6f1e8;color:#070605';button.addEventListener('click',function(){location.reload();});box.append(title,detail,button);hold.append(box);mark.replaceWith(hold);}setTimeout(check,15000);})();",
          }}
        />
        <Scripts />
      </body>
    </html>
  ),
});
