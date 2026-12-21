import test from 'node:test';

import assert from 'node:assert/strict';

import {
  pool
} from '../src/config/db.js';

import {
  createCategory,
  listCategories,
  requireCategory,
  updateCategory
} from '../src/controllers/category.controller.js';


test(

  'category create, list, validation and rename with mocked SQL',

  async () => {

    const original = pool.execute;


    const data = [

      {
        code: 'plot',
        name: 'Plots',
        kind: 'plot'
      }

    ];


    // Mock database queries.
    // No real database records are modified.

    pool.execute = async (
      sql,
      args = []
    ) => {

      if (sql.startsWith('SELECT')) {

        return [

          sql.includes('WHERE code=')

            ? data.filter(
                c => c.code === args[0]
              )

            : data

        ];

      }


      if (

        sql.startsWith(
          'INSERT INTO property_categories'
        )

      ) {

        data.push({

          code: args[0],

          name: args[1],

          kind: args[2]

        });


        return [
          {
            affectedRows: 1
          }
        ];

      }


      if (

        sql.startsWith(
          'UPDATE property_categories'
        )

      ) {

        data.find(
          c => c.code === args[1]
        ).name = args[0];


        return [
          {
            affectedRows: 1
          }
        ];

      }


      if (

        sql.startsWith(
          'INSERT INTO audit_logs'
        )

      ) {

        return [
          {
            affectedRows: 1
          }
        ];

      }


      throw new Error(
        'Unexpected SQL ' + sql
      );

    };


    const res = {

      statusCode: 200,

      status(n) {

        this.statusCode = n;

        return this;

      },

      json(v) {

        this.value = v;

      }

    };


    const req = {

      user: {
        id: 1
      },

      ip: '127.0.0.1',

      body: {
        name: 'Luxury Villas'
      }

    };


    try {

      await createCategory(
        req,
        res
      );


      assert.equal(
        res.statusCode,
        201
      );


      assert.equal(
        res.value.code,
        'luxury-villas'
      );


      assert.equal(
        (
          await requireCategory(
            'luxury-villas'
          )
        ).kind,
        'other'
      );


      await listCategories(
        req,
        res
      );


      assert.equal(
        res.value.data.length,
        2
      );


      await updateCategory(

        {
          ...req,

          params: {
            code: 'luxury-villas'
          },

          body: {
            name: 'Premium Villas'
          }

        },

        res

      );


      assert.equal(

        (
          await requireCategory(
            'luxury-villas'
          )
        ).name,

        'Premium Villas'

      );


      await assert.rejects(

        requireCategory('missing'),

        {
          status: 400
        }

      );


      await assert.rejects(

        createCategory(

          {
            ...req,

            body: {
              name: 'All'
            }

          },

          res

        ),

        {
          status: 400
        }

      );


      await assert.rejects(

        updateCategory(

          {
            ...req,

            params: {
              code: 'luxury-villas'
            },

            body: {
              kind: 'flat'
            }

          },

          res

        ),

        {
          status: 400
        }

      );


    } finally {

      pool.execute = original;

      await pool.end();

    }

  }

);