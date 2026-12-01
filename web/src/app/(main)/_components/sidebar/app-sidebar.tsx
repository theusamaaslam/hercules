"use client";

import Link from "next/link";

import { useShallow } from "zustand/react/shallow";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { APP_CONFIG } from "@/config/app-config";
import { useCurrentUser } from "@/hooks/use-current-user";
import { sidebarItems } from "@/navigation/sidebar/sidebar-items";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { CompanySwitcher } from "./company-switcher";
import { NavMain } from "./nav-main";
import { NavUser } from "./nav-user";

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const currentUser = useCurrentUser();
  const { sidebarVariant, sidebarCollapsible, isSynced } = usePreferencesStore(
    useShallow((s) => ({
      sidebarVariant: s.sidebarVariant,
      sidebarCollapsible: s.sidebarCollapsible,
      isSynced: s.isSynced,
    })),
  );

  const variant = isSynced ? sidebarVariant : props.variant;
  const collapsible = isSynced ? sidebarCollapsible : props.collapsible;

  return (
    <Sidebar {...props} variant={variant} collapsible={collapsible}>
      <SidebarHeader className="gap-1.5 border-b border-line-hairline">
        <SidebarMenu>
          <SidebarMenuItem>
            {/* size="lg" gives the brand row a 48px button; with the button's 8px
                padding that is a 32px content box, so the mark fits without being
                clipped by the button's overflow-hidden. In the collapsed icon rail
                the button becomes 32px (16px of content), so the mark steps down. */}
            <SidebarMenuButton asChild size="lg" className="gap-2.5">
              <Link prefetch={false} href="/function/tasks">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <picture className="contents">
                  <source srcSet="/logo.svg" type="image/svg+xml" />
                  <img
                    src="/logo.svg"
                    alt="Hercules"
                    width={32}
                    height={32}
                    className="size-8 shrink-0 rounded-md ring-1 ring-line-hairline group-data-[collapsible=icon]:size-4"
                  />
                </picture>
                <span className="truncate font-semibold text-h4 tracking-tight">{APP_CONFIG.name}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <CompanySwitcher />
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={sidebarItems} />
        {/* <NavDocuments items={data.documents} /> */}
        {/* <NavSecondary items={data.navSecondary} className="mt-auto" /> */}
      </SidebarContent>
      <SidebarFooter className="border-t border-line-hairline">
        <NavUser user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  );
}
