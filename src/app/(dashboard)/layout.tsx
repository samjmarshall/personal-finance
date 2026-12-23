import { AppNav, MobileNav } from "~/components/app-nav";
import { ApplyProgress } from "~/components/apply-progress";
import { AsyncBoundary } from "~/components/async-boundary";
import { NavMember, NavMemberSkeleton } from "~/components/nav-member";
import { SourceLink } from "~/components/source-link";

export default function DashboardLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<div className="flex min-h-screen bg-background">
			<AppNav
				member={
					<AsyncBoundary label="member" skeleton={<NavMemberSkeleton />}>
						<NavMember />
					</AsyncBoundary>
				}
			/>
			<div className="flex min-w-0 flex-1 flex-col">
				<MobileNav />
				<main className="flex-1">{children}</main>
				<footer className="px-4 pb-6 text-center sm:px-8">
					<SourceLink />
				</footer>
				<ApplyProgress />
			</div>
		</div>
	);
}
