"use strict";

const IMAGE_RULES = Object.freeze({
  students: {
    table: "eduall_students",
    id: "ed_student_id",
    pathColumn: "ed_student_picture",
    tenantColumn: "ed_student_institute_code",
    owner: "student",
  },
  student_pictures: {
    table: "eduall_students",
    id: "ed_student_id",
    pathColumn: "ed_student_picture",
    tenantColumn: "ed_student_institute_code",
    owner: "student",
  },
  employees: {
    table: "eduall_employees",
    id: "ed_employee_id",
    pathColumn: "ed_employee_picture",
    tenantColumn: "ed_employee_institute_code",
    owner: "employee",
  },
  parents: {
    table: "eduall_parents",
    id: "ed_parent_id",
    pathColumn: "ed_parent_picture",
    tenantColumn: "ed_parent_institute_code",
    owner: "parent",
  },
  products: {
    table: "eduall_products",
    id: "ed_product_id",
    pathColumn: "ed_product_picture",
    tenantColumn: "ed_product_institute_code",
    owner: "school",
  },
  vehicles: {
    table: "eduall_transport_vehicles",
    id: "ed_transport_vehicle_id",
    pathColumn: "ed_transport_vehicle_picture",
    tenantColumn: "ed_transport_vehicle_institute_code",
    owner: "school",
  },
  drivers: {
    table: "eduall_transport_drivers",
    id: "ed_transport_driver_id",
    pathColumn: "ed_transport_driver_picture",
    tenantColumn: "ed_transport_driver_institute_code",
    owner: "school",
  },
  books: {
    table: "eduall_library_books",
    id: "ed_library_book_id",
    pathColumn: "ed_library_book_picture",
    tenantColumn: "ed_library_book_institute_code",
    owner: "school",
  },
});

module.exports = { IMAGE_RULES };
