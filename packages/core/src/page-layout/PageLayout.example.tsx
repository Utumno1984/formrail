import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  Button,
  Input,
  PageLayout,
  Title,
} from '@formrail/core';

export function ReportPage() {
  // Every slot is optional: one that is not given, or whose content renders nothing, takes no space.
  // No padding and no landmark: the surrounding layout gives the margin, and the rows are `div`s.
  return (
    <PageLayout
      breadcrumbs={
        <Breadcrumb>
          <BreadcrumbItem>
            <BreadcrumbLink href="#home" onClick={(event) => event.preventDefault()}>
              Home
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbPage>Reports</BreadcrumbPage>
          </BreadcrumbItem>
        </Breadcrumb>
      }
      title={<Title level={1}>Reports</Title>}
      actions={
        <>
          <Button variant="secondary">Export</Button>
          <Button>Create</Button>
        </>
      }
      info={<p style={{ margin: 0 }}>24 reports, last updated today</p>}
      filters={<Input aria-label="Search reports" placeholder="Search reports" />}
      footer={<p style={{ margin: 0 }}>End of the list</p>}
    >
      {/* The body takes the remaining height. In a parent with a height it is the only part that shrinks. */}
      <p style={{ margin: 0 }}>The body of the page.</p>
    </PageLayout>
  );
}
